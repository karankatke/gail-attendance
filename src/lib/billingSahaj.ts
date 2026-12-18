import JSZip from "jszip";
import { requireClient } from "./supabase";
import { downloadBucketFile } from "./billingDb";
import type { BillingBill, BillingContract } from "./billing";
import type { SahajFlatRow } from "./sahajFlats";

const METER_BUCKET = "meter-photos";
const MAX_SAHAJ_BYTES = 1.5 * 1024 * 1024 - 1;

function sanitizePart(s: string): string {
  return (
    (s || "")
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 60) || "file"
  );
}

function fileNameBase(row: SahajFlatRow): string {
  const parts = [
    "BP",
    row.bpNumber || "NO-BP",
    row.flatNumber || "FLAT",
    row.consumerName || "",
  ].filter((x, i) => i < 3 || x);
  return sanitizePart(parts.join("_"));
}

function extFor(blob: Blob, path: string): string {
  const type = (blob.type || "").toLowerCase();
  if (type.includes("png")) return "png";
  if (type.includes("webp")) return "webp";
  if (type.includes("jpeg") || type.includes("jpg")) return "jpg";
  const m = /\.([a-z0-9]+)(?:\?|$)/i.exec(path);
  return m ? m[1].toLowerCase() : "jpg";
}

function uniqueName(base: string, ext: string, used: Set<string>): string {
  let name = `${base}.${ext}`;
  let i = 2;
  while (used.has(name.toLowerCase())) {
    name = `${base}_${i}.${ext}`;
    i++;
  }
  used.add(name.toLowerCase());
  return name;
}

async function loadImageElement(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Could not read image"));
      img.src = url;
    });
  } finally {
    // revoke after load; caller draws synchronously from the loaded image
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

async function ensureUnderLimit(
  blob: Blob,
  name: string,
): Promise<{ blob: Blob; name: string }> {
  if (blob.size <= MAX_SAHAJ_BYTES) return { blob, name };
  if (typeof document === "undefined") return { blob, name };
  try {
    const img = await loadImageElement(blob);
    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;
    let quality = 0.9;
    let out: Blob | null = null;
    for (let attempt = 0; attempt < 16; attempt++) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(width));
      canvas.height = Math.max(1, Math.round(height));
      const ctx = canvas.getContext("2d");
      if (!ctx) break;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const candidate = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), "image/jpeg", quality),
      );
      if (candidate) out = candidate;
      if (out && out.size <= MAX_SAHAJ_BYTES) break;
      if (quality > 0.55) {
        quality = Math.max(0.5, quality - 0.12);
      } else {
        width *= 0.82;
        height *= 0.82;
        quality = 0.72;
      }
    }
    if (out) {
      const newName = name.replace(/\.[^.]+$/, ".jpg");
      return { blob: out, name: newName };
    }
  } catch {
    // fall through to original file
  }
  return { blob, name };
}

function csvCell(v: string | number): string {
  const s = String(v ?? "");
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export interface SahajZipResult {
  blob: Blob;
  included: number;
  missingMeter: number;
  missingForm: number;
  missingBp: number;
  totalFlats: number;
}

export async function buildSahajZip(flats: SahajFlatRow[]): Promise<SahajZipResult> {
  const zip = new JSZip();
  const meterFolder = zip.folder("Meter_Photos")!;
  const formFolder = zip.folder("Scan_Forms")!;
  const usedMeter = new Set<string>();
  const usedForm = new Set<string>();
  const indexRows: string[][] = [
    [
      "Site",
      "Flat",
      "Consumer",
      "BP No",
      "Meter No",
      "Meter Photo File",
      "Meter Photo KB",
      "JMR Scan File",
      "JMR Scan KB",
      "Notes",
    ],
  ];
  let included = 0;
  let missingMeter = 0;
  let missingForm = 0;
  let missingBp = 0;

  for (const row of flats) {
    const base = fileNameBase(row);
    if (!row.bpNumber) missingBp++;
    const notes: string[] = [];
    if (!row.bpNumber) notes.push("BP number missing");

    let meterName = "";
    let meterKb = "";
    if (!row.meterPhotoPath) {
      missingMeter++;
      notes.push("Meter photo missing in app");
    } else {
      const raw = await downloadBucketFile(row.meterPhotoPath, METER_BUCKET);
      if (!raw) {
        missingMeter++;
        notes.push("Meter photo file not found in storage");
      } else {
        const name = uniqueName(base, extFor(raw, row.meterPhotoPath), usedMeter);
        const fixed = await ensureUnderLimit(raw, name);
        meterFolder.file(fixed.name, fixed.blob);
        included++;
        meterName = fixed.name;
        meterKb = (fixed.blob.size / 1024).toFixed(1);
        if (fixed.blob.size > MAX_SAHAJ_BYTES) notes.push("Meter photo over 1.5 MB");
      }
    }

    let formName = "";
    let formKb = "";
    if (!row.formPhotoPath) {
      missingForm++;
      notes.push("JMR/GAIL form scan missing in app");
    } else {
      const raw = await downloadBucketFile(row.formPhotoPath, METER_BUCKET);
      if (!raw) {
        missingForm++;
        notes.push("JMR/GAIL form file not found in storage");
      } else {
        const name = uniqueName(base, extFor(raw, row.formPhotoPath), usedForm);
        const fixed = await ensureUnderLimit(raw, name);
        formFolder.file(fixed.name, fixed.blob);
        included++;
        formName = fixed.name;
        formKb = (fixed.blob.size / 1024).toFixed(1);
        if (fixed.blob.size > MAX_SAHAJ_BYTES) notes.push("JMR scan over 1.5 MB");
      }
    }

    indexRows.push([
      row.siteName,
      row.flatNumber,
      row.consumerName,
      row.bpNumber,
      row.meterNumber,
      meterName,
      meterKb,
      formName,
      formKb,
      notes.join("; "),
    ]);
  }

  zip.file(
    "INDEX.csv",
    "\uFEFF" + indexRows.map((r) => r.map(csvCell).join(",")).join("\r\n"),
  );
  const blob = await zip.generateAsync({ type: "blob", compression: "DEFLATE" });
  return { blob, included, missingMeter, missingForm, missingBp, totalFlats: flats.length };
}

export function sahajZipName(contract: BillingContract, bill: BillingBill): string {
  return `${bill.ra_no}_${contract.work_type}_Sahaj_Upload.zip`;
}

/* ------------------------------------------------------------------ */
/* Sahaj assignment Excel import + tracker persistence                 */
/* ------------------------------------------------------------------ */

interface ParsedAssignment {
  bp_number: string;
  consumer_name: string | null;
  mobile_masked: string | null;
  address: string | null;
}

function cellText(v: unknown): string {
  if (v == null) return "";
  if (typeof v === "object" && v !== null && "text" in (v as any)) {
    return String((v as any).text ?? "").trim();
  }
  if (typeof v === "object" && v !== null && "result" in (v as any)) {
    return String((v as any).result ?? "").trim();
  }
  return String(v).trim();
}

function cleanBp(v: unknown): string {
  return cellText(v)
    .replace(/\.0$/, "")
    .replace(/\s+/g, "")
    .trim();
}

export async function parseSahajWorkbook(buffer: ArrayBuffer): Promise<{
  assignments: ParsedAssignment[];
  duplicates: number;
}> {
  const mod = (await import("exceljs")) as unknown as ExcelJSModule & {
    default?: ExcelJSModule;
  };
  const ExcelJS = mod.default ?? mod;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as never);
  for (const ws of wb.worksheets) {
    let headerRow = 0;
    let cols: { bp?: number; name?: number; mobile?: number; address?: number } = {};
    for (let r = 1; r <= Math.min(ws.rowCount, 20); r++) {
      const found: typeof cols = {};
      for (let c = 1; c <= Math.min(ws.columnCount, 20); c++) {
        const h = cellText(ws.getCell(r, c).value).toLowerCase().replace(/\s+/g, "");
        if (!h) continue;
        if (!found.bp && (h.includes("bpno") || h === "bp" || h.includes("bpnumber"))) found.bp = c;
        if (!found.name && h === "name") found.name = c;
        if (!found.mobile && h.includes("mobile")) found.mobile = c;
        if (!found.address && h.includes("address")) found.address = c;
      }
      if (found.bp) {
        headerRow = r;
        cols = found;
        break;
      }
    }
    if (!headerRow || !cols.bp) continue;
    const map = new Map<string, ParsedAssignment>();
    let duplicates = 0;
    for (let r = headerRow + 1; r <= ws.rowCount; r++) {
      const bp = cleanBp(ws.getCell(r, cols.bp).value);
      if (!bp) continue;
      if (map.has(bp)) {
        duplicates++;
        continue;
      }
      map.set(bp, {
        bp_number: bp,
        consumer_name: cols.name ? cellText(ws.getCell(r, cols.name).value) || null : null,
        mobile_masked: cols.mobile ? cellText(ws.getCell(r, cols.mobile).value) || null : null,
        address: cols.address ? cellText(ws.getCell(r, cols.address).value) || null : null,
      });
    }
    return { assignments: [...map.values()], duplicates };
  }
  throw new Error("No BP number column found in the Sahaj workbook.");
}

export async function importSahajAssignments(file: File): Promise<{
  imported: number;
  duplicates: number;
}> {
  const { assignments, duplicates } = await parseSahajWorkbook(await file.arrayBuffer());
  const client = requireClient();
  const asOf = /as of ([^.]*)/i.exec(file.name)?.[1]?.trim() ?? file.name;
  const rows = assignments.map((a) => ({
    ...a,
    source_file: file.name,
    as_of_label: asOf.slice(0, 80),
    imported_at: new Date().toISOString(),
  }));
  for (let i = 0; i < rows.length; i += 300) {
    const chunk = rows.slice(i, i + 300);
    const { error } = await client
      .from("sahaj_assignments")
      .upsert(chunk, { onConflict: "bp_number" });
    if (error) throw error;
  }
  return { imported: rows.length, duplicates };
}

export async function saveSahajTracker(input: {
  contract_key: string;
  location_id: string;
  site_flat_id: string | null;
  bp_number: string | null;
  flat_number: string;
  consumer_name: string | null;
  meter_number: string | null;
  meter_details_done: boolean;
  meter_photo_uploaded: boolean;
  gi_ready: boolean;
  rfc_mail_sent: boolean;
  rfc_approved: boolean;
  gail_form_uploaded: boolean;
  notes: string | null;
  updated_by: string;
}): Promise<void> {
  const client = requireClient();
  const { error } = await client.from("sahaj_tracker").upsert(
    { ...input, updated_at: new Date().toISOString() },
    { onConflict: "contract_key,location_id,flat_number" },
  );
  if (error) throw error;
}

export type ExcelJSModule = typeof import("exceljs");
