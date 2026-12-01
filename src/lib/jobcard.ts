import type { jsPDF } from "jspdf";
import { parseISO } from "./dates";
import { giTotal, isometricJpegDataUrl, mlcTotal, normaliseDrawing } from "./isometric";
import type { MeterRecord, SiteFlat } from "./types";

const BASE = import.meta.env.BASE_URL;
const TEMPLATE_XLSX = `${BASE}gail-jobcard.xlsx`;
const TEMPLATE_PDF = `${BASE}gail-jobcard-blank.jpg`;

const PAGE_W = 595.32;
const PAGE_H = 841.92;

function dmy(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = parseISO(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${String(d.getDate()).padStart(2, "0")}-${String(d.getMonth() + 1).padStart(
    2,
    "0",
  )}-${d.getFullYear()}`;
}

function valueOf(value: string | null | undefined): string {
  return (value ?? "").trim();
}

function jobCardValues(
  siteName: string,
  flat: SiteFlat,
  rec: MeterRecord,
): {
  bp: string;
  street: string;
  area: string;
  city: string;
  customer: string;
  house: string;
  tower: string;
  contact: string;
  meterNo: string;
  meterLocation: string;
  installation: string;
  testing: string;
  gi: number | null;
  mlc: number | null;
} {
  const drawing = rec.isometric ? normaliseDrawing(rec.isometric) : null;
  const drawingGi =
    drawing && drawing.gi.segments.length > 0 ? giTotal(drawing) : null;
  const drawingMlc =
    drawing && drawing.mlc.total_m != null ? mlcTotal(drawing) : null;
  return {
    bp: valueOf(flat.bp_number),
    street: valueOf(siteName),
    area: valueOf(flat.society),
    city: "BENGALURU",
    customer: valueOf(flat.consumer_name),
    house: valueOf(flat.flat_number),
    tower: valueOf(flat.tower),
    contact: valueOf(rec.sheet_status?.contact),
    meterNo: valueOf(rec.meter_reading),
    meterLocation: "INSIDE",
    installation: dmy(rec.work_date),
    testing: dmy(rec.work_date),
    gi: drawingGi ?? rec.gi_pipe_length_m,
    mlc: drawingMlc ?? rec.mlc_pipe_length_m,
  };
}

async function fetchBlob(url: string): Promise<Blob> {
  const res = await fetch(url);
  if (!res.ok) throw new Error("Could not load the job card template.");
  return res.blob();
}

async function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read the job card template."));
    reader.readAsDataURL(blob);
  });
}

let backgroundPromise: Promise<string> | null = null;
function loadBackground(): Promise<string> {
  if (!backgroundPromise) {
    backgroundPromise = fetchBlob(TEMPLATE_PDF).then(blobToDataUrl);
  }
  return backgroundPromise;
}

let xlsxPromise: Promise<ArrayBuffer> | null = null;
function loadXlsxTemplate(): Promise<ArrayBuffer> {
  if (!xlsxPromise) {
    xlsxPromise = fetchBlob(TEMPLATE_XLSX).then((blob) => blob.arrayBuffer());
  }
  return xlsxPromise;
}

/* ------------------------------------------------------------------ */
/* PDF                                                                 */
/* ------------------------------------------------------------------ */

export async function buildJobCardPdf(
  siteName: string,
  flat: SiteFlat,
  rec: MeterRecord,
): Promise<jsPDF> {
  const { jsPDF: JsPDF } = await import("jspdf");
  const v = jobCardValues(siteName, flat, rec);

  const doc = new JsPDF({
    unit: "pt",
    format: [PAGE_W, PAGE_H],
    orientation: "portrait",
    compress: true,
  });

  const background = await loadBackground();
  doc.addImage(background, "JPEG", 0, 0, PAGE_W, PAGE_H);

  doc.setFont("helvetica", "normal");
  doc.setTextColor(20, 20, 20);
  doc.setFontSize(7.2);

  const centred = (text: string, cx: number, y: number) => {
    if (text) doc.text(text, cx, y, { align: "center", maxWidth: 98 });
  };

  // Customer details.
  centred(v.bp, 117, 137.3);
  centred(v.street, 258, 144.3);
  centred(v.customer, 117, 151.3);
  centred(v.house, 117, 168.2);
  centred(v.area, 258, 168.2);
  centred(v.tower, 117, 183.2);
  centred(v.contact, 258, 183.2);

  // Technical details. The template already prints these labels.
  doc.text(v.meterNo, 363, 144.3, { maxWidth: 96 });
  doc.text(v.installation, 396, 167.2, { maxWidth: 65 });
  doc.text(v.testing, 375, 182.2, { maxWidth: 85 });
  doc.text(v.meterLocation, 520, 181.5, { align: "center", maxWidth: 90 });

  // Drawing with our own isometric grid, covering the template grid area.
  const isometric = normaliseDrawing(rec.isometric);
  if (rec.isometric) {
    const jpg = await isometricJpegDataUrl(isometric, {
      width: 1500,
      height: 728,
      totals: "full",
      background: "#ffffff",
      grid: true,
    });
    doc.addImage(jpg, "JPEG", 23, 199, 550.5, 267);
  } else {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10.2);
    if (v.gi != null && v.gi > 0) {
      doc.setTextColor(15, 23, 42);
      doc.text(`GI PIPE :- ${Number(v.gi).toFixed(2)} m`, 28, 466.5);
    }
    if (v.mlc != null && v.mlc > 0) {
      doc.setTextColor(220, 38, 38);
      doc.text(`${Number(v.mlc).toFixed(2)} m`, 484, 466.5);
    }
  }

  // Bill of material quantities.
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.2);
  doc.setTextColor(20, 20, 20);
  if (v.gi != null) doc.text(Number(v.gi).toFixed(2), 239, 633, { align: "center" });
  if (v.mlc != null) doc.text(Number(v.mlc).toFixed(2), 239, 648, { align: "center" });

  return doc;
}

/* ------------------------------------------------------------------ */
/* Excel                                                               */
/* ------------------------------------------------------------------ */

export async function buildJobCardExcel(
  siteName: string,
  flat: SiteFlat,
  rec: MeterRecord,
): Promise<Blob> {
  type ExcelJSModule = typeof import("exceljs");
  let ExcelJS: ExcelJSModule;
  try {
    const mod = (await import("exceljs")) as unknown as ExcelJSModule & {
      default?: ExcelJSModule;
    };
    ExcelJS = mod.default ?? mod;
  } catch {
    throw new Error("The Excel builder did not load. Use the PDF instead.");
  }

  const v = jobCardValues(siteName, flat, rec);
  const wb = new ExcelJS.Workbook();
  const buffer = await loadXlsxTemplate();
  await wb.xlsx.load(buffer);

  const ws = wb.getWorksheet("Sheet2") ?? wb.worksheets[0];
  if (!ws) throw new Error("The job card template has no sheet.");

  const set = (
    address: string,
    value: string | number,
    align: "left" | "center" = "center",
  ) => {
    if (value === "" || value == null) return;
    const cell = ws.getCell(address);
    cell.value = value;
    cell.alignment = { horizontal: align, vertical: "middle", wrapText: true };
  };

  set("B7", v.bp);
  set("E7", v.street);
  set("B8", v.customer);
  set("B9", v.house);
  set("E9", v.area);
  set("B10", v.tower);
  set("E10", v.contact);
  set("H7", `METER NO : ${v.meterNo}`, "left");
  set("L7", `METER LOCATION : ${v.meterLocation}`, "center");
  set("H9", `INSTALLATION DATE : ${v.installation}`, "left");
  set("H10", `TESTING DATE: ${v.testing}`, "left");

  if (v.gi != null) {
    const cell = ws.getCell("F74");
    cell.value = Number(v.gi);
    cell.numFmt = "0.00";
    cell.alignment = { horizontal: "center", vertical: "middle" };
  }
  if (v.mlc != null) {
    const cell = ws.getCell("F75");
    cell.value = Number(v.mlc);
    cell.numFmt = "0.00";
    cell.alignment = { horizontal: "center", vertical: "middle" };
  }

  if (rec.isometric) {
    const jpg = await isometricJpegDataUrl(normaliseDrawing(rec.isometric), {
      width: 2400,
      height: 1333,
      totals: "full",
      background: "#ffffff",
      grid: true,
    });
    const base64 = jpg.slice(jpg.indexOf(",") + 1);
    const imageId = wb.addImage({ base64, extension: "jpeg" });
    // Match the merged A12:L60 drawing box (2711 x 1504 pt ≈ 3615 x 2006 px).
    ws.addImage(imageId, {
      tl: { col: 0, row: 11 },
      ext: { width: 3615, height: 2006 },
      editAs: "oneCell",
    });
  }

  const out = await wb.xlsx.writeBuffer();
  return new Blob([out as ArrayBuffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

/* ------------------------------------------------------------------ */
/* Sharing                                                             */
/* ------------------------------------------------------------------ */

export function jobCardFileName(
  siteName: string,
  flatNumber: string,
  kind: "pdf" | "xlsx",
): string {
  const slug = siteName.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "");
  const safeFlat = flatNumber.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "");
  return `${slug}-${safeFlat}-jobcard.${kind}`;
}

export async function shareJobCard(
  data: jsPDF | Blob,
  filename: string,
): Promise<"shared" | "downloaded"> {
  const blob = data instanceof Blob ? data : data.output("blob");
  const file = new File([blob], filename, {
    type:
      blob.type ||
      (filename.endsWith(".xlsx")
        ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        : "application/pdf"),
  });

  const nav = navigator as Navigator & {
    canShare?: (payload: { files: File[] }) => boolean;
    share?: (payload: { files: File[]; title?: string }) => Promise<void>;
  };

  if (nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: filename });
      return "shared";
    } catch {
      // cancelled or blocked — fall through to a download
    }
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  return "downloaded";
}
