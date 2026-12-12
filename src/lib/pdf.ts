import type { jsPDF } from "jspdf";
import { isRecordComplete, meterFieldTotal, meterPhotoUrl, missingMeterFields } from "./meters";
import { prettyDate, prettyDateLong, todayISO } from "./dates";
import type { MeterFlatRow, MeterRecord, SiteFlat } from "./types";

const M = 14;
const PAGE_W = 210;
const CONTENT_W = PAGE_W - M * 2;

/** Keep text inside the PDF's built-in WinAnsi font. */
function pdfText(value: string): string {
  return value
    .replace(/₹/g, "Rs.")
    .replace(/[·•]/g, "-")
    .replace(/[–—]/g, "-")
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\u00a0/g, " ")
    .normalize("NFKD")
    .replace(/[^\x20-\x7E\n]/g, "");
}

interface Img {
  data: string;
  width: number;
  height: number;
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(new Error("Could not read image"));
    r.readAsDataURL(blob);
  });
}

async function dataUrlImage(data: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("bad image"));
    img.src = data;
  });
}

async function loadImage(path: string | null): Promise<Img | null> {
  const url = await meterPhotoUrl(path);
  if (!url) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const data = await blobToDataUrl(await res.blob());
    const img = await dataUrlImage(data);
    if (!img.naturalWidth || !img.naturalHeight) return null;
    return { data, width: img.naturalWidth, height: img.naturalHeight };
  } catch {
    return null;
  }
}

/**
 * Re-encode the stored photo as a smaller JPEG. Only used when the
 * photo-only PDF would otherwise cross the 1 MB upload limit.
 */
async function reencodeJpeg(img: Img, maxDim: number, quality: number): Promise<Img> {
  const src = await dataUrlImage(img.data);
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const width = Math.max(1, Math.round(img.width * scale));
  const height = Math.max(1, Math.round(img.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return img;
  ctx.drawImage(src, 0, 0, width, height);
  return { data: canvas.toDataURL("image/jpeg", quality), width, height };
}

/** Draw an image fitted into a box; returns the drawn height. */
function drawFitted(
  doc: jsPDF,
  img: Img,
  x: number,
  y: number,
  maxW: number,
  maxH: number,
): number {
  const ratio = img.height / img.width;
  let w = maxW;
  let h = w * ratio;
  if (h > maxH) {
    h = maxH;
    w = h / ratio;
  }
  doc.addImage(img.data, "JPEG", x, y, w, h);
  return h;
}

function drawFittedCentered(
  doc: jsPDF,
  img: Img,
  x: number,
  y: number,
  maxW: number,
  maxH: number,
): number {
  const ratio = img.height / img.width;
  let w = maxW;
  let h = w * ratio;
  if (h > maxH) {
    h = maxH;
    w = h / ratio;
  }
  doc.addImage(img.data, "JPEG", x + (maxW - w) / 2, y, w, h);
  return h;
}

function placeholder(doc: jsPDF, x: number, y: number, w: number, h: number, label: string) {  doc.setDrawColor(200);
  doc.setFillColor(245, 247, 250);
  doc.roundedRect(x, y, w, h, 2, 2, "FD");
  doc.setTextColor(150);
  doc.setFontSize(9);
  doc.text(label, x + w / 2, y + h / 2, { align: "center" });
}

function fieldRows(
  siteName: string,
  flat: SiteFlat,
  rec: MeterRecord | null,
): [string, string][] {
  const rows: [string, string][] = [
    ["Site", siteName],
    ["Tower", flat.tower ?? "—"],
    ["Flat number", flat.flat_number],
    ["Floor", flat.floor != null ? String(flat.floor) : "—"],
    ["Consumer name", flat.consumer_name ?? "—"],
    ["BP number", flat.bp_number ?? "—"],
    ["Application no.", flat.application_no ?? "—"],
    ["Meter number", rec?.meter_reading ?? "—"],
    [
      "Initial meter reading",
      rec?.initial_meter_reading != null ? String(rec.initial_meter_reading) : "—",
    ],
    ["Meter make", rec?.meter_make ?? "—"],
    ["Meter side", rec?.meter_side ?? "—"],
    [
      "GI piping",
      rec?.gi_pipe_length_m != null ? `${rec.gi_pipe_length_m.toFixed(2)} m` : "—",
    ],
    [
      "MLC piping",
      rec?.mlc_pipe_length_m != null ? `${rec.mlc_pipe_length_m.toFixed(2)} m` : "—",
    ],
    [
      "Total piping",
      rec?.gi_pipe_length_m != null && rec?.mlc_pipe_length_m != null
        ? `${(rec.gi_pipe_length_m + rec.mlc_pipe_length_m).toFixed(2)} m (GI + MLC)`
        : "—",
    ],
    ...(rec?.reported_total_piping_m != null
      ? ([
          [
            "Sheet total piping",
            `${Number(rec.reported_total_piping_m).toFixed(2)} m (GI + MLC)`,
          ],
        ] as [string, string][])
      : []),
    ["Work date", rec?.work_date ? prettyDate(rec.work_date) : "—"],
  ];
  if (rec?.remarks && rec.remarks.trim()) rows.push(["Remarks", rec.remarks.trim()]);
  return rows;
}

interface StatusInfo {
  complete: boolean;
  label: string;
  missing: string[];
  done: number;
}

function statusInfo(rec: MeterRecord | null, scope: SiteFlat["work_scope"]): StatusInfo {
  if (!rec) {
    return { complete: false, label: "Not started", missing: [], done: 0 };
  }
  const total = meterFieldTotal(scope);
  const missing = missingMeterFields(rec, scope);
  const done = Math.max(0, total - missing.length);
  return {
    complete: missing.length === 0,
    label: missing.length === 0 ? "Complete" : `${done}/${total} details`,
    missing,
    done,
  };
}

function drawStatusBadge(doc: jsPDF, right: number, top: number, info: StatusInfo) {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  const width = doc.getTextWidth(info.label) + 8;
  const x = right - width;
  const fill: [number, number, number] = info.complete
    ? [236, 253, 245]
    : info.done > 0
      ? [255, 251, 235]
      : [254, 242, 242];
  const stroke: [number, number, number] = info.complete
    ? [153, 246, 228]
    : info.done > 0
      ? [253, 230, 138]
      : [254, 205, 211];
  const text: [number, number, number] = info.complete
    ? [15, 118, 110]
    : info.done > 0
      ? [180, 83, 9]
      : [190, 18, 60];
  doc.setFillColor(fill[0], fill[1], fill[2]);
  doc.setDrawColor(stroke[0], stroke[1], stroke[2]);
  doc.roundedRect(x, top, width, 7, 2, 2, "FD");
  doc.setTextColor(text[0], text[1], text[2]);
  doc.text(info.label, x + width / 2, top + 4.8, { align: "center" });
}

function renderFlatPage(
  doc: jsPDF,
  siteName: string,
  flat: SiteFlat,
  rec: MeterRecord | null,
  meterImg: Img | null,
  valveImg: Img | null,
  showStove = true,
  statusDate = todayISO(),
) {
  const info = statusInfo(rec, flat.work_scope);

  // Header
  doc.setFontSize(9);
  doc.setTextColor(120);
  doc.text(pdfText(siteName.toUpperCase()), M, M);
  drawStatusBadge(doc, PAGE_W - M, M - 4, info);
  doc.setFontSize(17);
  doc.setTextColor(17);
  doc.text(`Flat ${pdfText(flat.flat_number)}`, M, M + 7);
  doc.setFontSize(10);
  doc.setTextColor(95);
  doc.text("Gas meter conversion - Internal status", M, M + 13);
  doc.setDrawColor(215);
  doc.line(M, M + 16, PAGE_W - M, M + 16);

  // Fields
  let y = M + 24;
  doc.setFontSize(10);
  const labelX = M;
  const valueX = 78;
  for (const [label, value] of fieldRows(siteName, flat, rec)) {
    doc.setTextColor(120);
    doc.text(pdfText(label), labelX, y);
    doc.setTextColor(20);
    const lines = doc.splitTextToSize(pdfText(value), PAGE_W - M - valueX);
    doc.text(lines[0] ?? "", valueX, y);
    y += 6.5;
  }

  // Missing / status box
  y += 2;
  const body = info.complete
    ? "All required meter details, photos and the GAIL form are filled."
    : rec
      ? info.missing.join(", ")
      : "No meter record yet. Nothing has been filled for this flat.";
  const heading = info.complete
    ? "All details filled"
    : rec
      ? `Missing details (${info.missing.length})`
      : "Not started";
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  const bodyLines = doc.splitTextToSize(pdfText(body), CONTENT_W - 6);
  const boxH = 9 + bodyLines.length * 3.6;
  const fill: [number, number, number] = info.complete
    ? [236, 253, 245]
    : rec
      ? [255, 251, 235]
      : [254, 242, 242];
  const stroke: [number, number, number] = info.complete
    ? [153, 246, 228]
    : rec
      ? [253, 230, 138]
      : [254, 205, 211];
  const ink: [number, number, number] = info.complete
    ? [15, 118, 110]
    : rec
      ? [146, 64, 14]
      : [190, 18, 60];
  doc.setFillColor(fill[0], fill[1], fill[2]);
  doc.setDrawColor(stroke[0], stroke[1], stroke[2]);
  doc.roundedRect(M, y, CONTENT_W, boxH, 2, 2, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(8.5);
  doc.setTextColor(ink[0], ink[1], ink[2]);
  doc.text(heading, M + 3, y + 4.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.text(bodyLines, M + 3, y + 9);
  y += boxH + 3;

  // Photos
  const gap = 6;
  const boxW = showStove ? (CONTENT_W - gap) / 2 : CONTENT_W;
  const boxH2 = showStove ? 74 : 95;
  const meterX = M;
  const valveX = M + boxW + gap;

  doc.setFontSize(10);
  doc.setTextColor(60);
  doc.text("Meter photo", meterX, y);
  if (showStove) doc.text("Stove photo (on)", valveX, y);
  const imgY = y + 3;

  if (meterImg) drawFitted(doc, meterImg, meterX, imgY, boxW, boxH2);
  else placeholder(doc, meterX, imgY, boxW, boxH2, "No photo");

  if (showStove) {
    if (valveImg) drawFitted(doc, valveImg, valveX, imgY, boxW, boxH2);
    else placeholder(doc, valveX, imgY, boxW, boxH2, "No photo");
  }

  // Footer
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8);
  doc.setTextColor(150);
  doc.text(
    `Status as on ${prettyDateLong(statusDate)} - Internal status record`,
    M,
    297 - 8,
  );
}

function renderFormPage(
  doc: jsPDF,
  siteName: string,
  flat: SiteFlat,
  rec: MeterRecord,
  formImg: Img | null,
) {
  doc.setFontSize(9);
  doc.setTextColor(120);
  doc.text(pdfText(siteName.toUpperCase()), M, M);
  doc.setFontSize(15);
  doc.setTextColor(17);
  doc.text(`Flat ${pdfText(flat.flat_number)} - GAIL form`, M, M + 7);
  doc.setFontSize(10);
  doc.setTextColor(95);
  doc.text(
    `Meter no. ${pdfText(rec.meter_reading ?? "-")} - ${prettyDate(rec.work_date)}`,
    M,
    M + 13,
  );
  doc.setDrawColor(215);
  doc.line(M, M + 16, PAGE_W - M, M + 16);

  const top = M + 22;
  const maxH = 297 - top - 14;
  if (formImg) drawFittedCentered(doc, formImg, M, top, CONTENT_W, maxH);
  else placeholder(doc, M, top, CONTENT_W, maxH, "No form scan");

  doc.setFontSize(8);
  doc.setTextColor(150);
  doc.text(`Generated ${prettyDate(todayISO())} - Attendance Register`, M, 297 - 8);
}

export async function buildFlatPdf(siteName: string, flat: SiteFlat, rec: MeterRecord): Promise<jsPDF> {
  const { jsPDF: JsPDF } = await import("jspdf");
  const [meterImg, valveImg, formImg] = await Promise.all([
    loadImage(rec.meter_photo_path),
    loadImage(rec.valve_photo_path),
    loadImage(rec.form_photo_path),
  ]);
  const doc = new JsPDF({ unit: "mm", format: "a4" });
  renderFlatPage(doc, siteName, flat, rec, meterImg, valveImg);
  if (formImg) {
    doc.addPage();
    renderFormPage(doc, siteName, flat, rec, formImg);
  }
  return doc;
}

export async function buildSitePdf(
  siteName: string,
  rows: MeterFlatRow[],
  onProgress?: (done: number, total: number) => void,
  statusDate = todayISO(),
): Promise<jsPDF> {
  const { jsPDF: JsPDF } = await import("jspdf");
  const doc = new JsPDF({ unit: "mm", format: "a4" });

  const complete = rows.filter((row) => isRecordComplete(row.record, row.flat.work_scope)).length;
  const towers = new Map<string, number>();
  for (const row of rows) {
    const key = row.flat.tower ?? "-";
    towers.set(key, (towers.get(key) ?? 0) + 1);
  }

  // Cover
  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.setTextColor(17);
  doc.text(pdfText(siteName), M, 40);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(12);
  doc.setTextColor(90);
  doc.text("Internal status report - Gas meter conversion", M, 50);
  doc.setDrawColor(215);
  doc.line(M, 54, PAGE_W - M, 54);

  doc.setFontSize(11);
  doc.setTextColor(30);
  doc.text(`Status as on: ${prettyDateLong(statusDate)}`, M, 66);
  doc.text(`Flats: ${rows.length}`, M, 74);
  doc.text(`Complete: ${complete}`, M, 82);
  doc.text(`Needs details: ${rows.length - complete}`, M, 90);

  if (towers.size > 0) {
    const towerText = [...towers.entries()]
      .map(([tower, count]) => `${tower === "-" ? "No tower" : `Tower ${tower}`} (${count})`)
      .join(", ");
    const lines = doc.splitTextToSize(pdfText(`Towers: ${towerText}`), CONTENT_W);
    doc.text(lines, M, 98);
  }

  doc.setFontSize(9);
  doc.setTextColor(110);
  const note = doc.splitTextToSize(
    "Each flat has its own page. Incomplete and not-started flats are included, with the missing details listed. Tower PDFs are only needed for towers with more than 10 flats.",
    CONTENT_W,
  );
  doc.text(note, M, 112);
  doc.setFontSize(8);
  doc.setTextColor(150);
  doc.text(`Status as on ${prettyDateLong(statusDate)} - Internal status record`, M, 297 - 8);

  let done = 0;
  for (const row of rows) {
    const rec = row.record;
    const [meterImg, valveImg] = await Promise.all([
      loadImage(rec?.meter_photo_path ?? null),
      loadImage(rec?.valve_photo_path ?? null),
    ]);
    doc.addPage();
    renderFlatPage(doc, siteName, row.flat, rec, meterImg, valveImg, true, statusDate);
    done += 1;
    onProgress?.(done, rows.length);
  }
  return doc;
}

/** "Century Linea status 7 December 2026.pdf" */
export function statusPdfFileName(siteName: string, date = todayISO()): string {
  const label = `${siteName} status ${prettyDateLong(date)}`;
  return `${label
    .replace(/[·•–—]/g, "-")
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, " ")
    .trim()}.pdf`;
}

export async function buildFormPdf(
  siteName: string,
  flat: SiteFlat,
  rec: MeterRecord,
): Promise<jsPDF> {
  const { jsPDF: JsPDF } = await import("jspdf");
  const formImg = await loadImage(rec.form_photo_path);
  const doc = new JsPDF({ unit: "mm", format: "a4" });
  renderFormPage(doc, siteName, flat, rec, formImg);
  return doc;
}

const PHOTO_PDF_LIMIT = 1_000_000;

/**
 * GAIL upload copy: the meter photo alone, as large as possible on the
 * page. No headings, no fields, no footer. Kept under 1 MB.
 */
export async function buildMeterPhotoPdf(
  _siteName: string,
  _flat: SiteFlat,
  rec: MeterRecord,
): Promise<jsPDF> {
  const { jsPDF: JsPDF } = await import("jspdf");
  const original = await loadImage(rec.meter_photo_path);
  if (!original) throw new Error("No meter photo");

  const make = (img: Img) => {
    const doc = new JsPDF({
      orientation: img.height >= img.width ? "portrait" : "landscape",
      unit: "mm",
      format: "a4",
      compress: true,
    });
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 4;
    const maxW = pageW - margin * 2;
    const maxH = pageH - margin * 2;
    const ratio = img.height / img.width;
    let w = maxW;
    let h = w * ratio;
    if (h > maxH) {
      h = maxH;
      w = h / ratio;
    }
    doc.addImage(img.data, "JPEG", (pageW - w) / 2, (pageH - h) / 2, w, h);
    return doc;
  };

  let doc = make(original);
  if (doc.output("blob").size <= PHOTO_PDF_LIMIT) return doc;

  for (const [maxDim, quality] of [
    [1500, 0.72],
    [1200, 0.62],
    [900, 0.5],
  ] as const) {
    const smaller = await reencodeJpeg(original, maxDim, quality);
    doc = make(smaller);
    if (doc.output("blob").size <= PHOTO_PDF_LIMIT) return doc;
  }
  return doc;
}

export function pdfFileName(
  siteName: string,
  flatNumber?: string,
  kind?: "form" | "meter",
): string {
  const slug = siteName.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "");
  const stamp = todayISO();
  if (!flatNumber) return `${slug}-meters-${stamp}.pdf`;
  const suffix = kind === "form" ? "gail-form" : kind === "meter" ? "meter-photo" : "meter";
  return `${slug}-${flatNumber}-${suffix}.pdf`;
}

/** Share via the native sheet when possible, otherwise download. */
export async function sharePdf(doc: jsPDF, filename: string): Promise<"shared" | "downloaded"> {
  const blob = doc.output("blob");
  const file = new File([blob], filename, { type: "application/pdf" });
  const nav = navigator as Navigator & {
    canShare?: (data: { files: File[] }) => boolean;
    share?: (data: { files: File[]; title?: string }) => Promise<void>;
  };
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: filename });
      return "shared";
    } catch {
      // user cancelled or share failed — fall back to download
    }
  }
  doc.save(filename);
  return "downloaded";
}
