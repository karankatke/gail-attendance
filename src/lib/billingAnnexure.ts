import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFPage } from "pdf-lib";
import JSZip from "jszip";
import {
  BILLING_DOCS_BUCKET,
  downloadBucketFile,
} from "./billingDb";
import type { BillingBill, BillingContract, RequiredDoc } from "./billing";
import { docTypeLabel, prettyDate, prettyPeriod } from "./billing";

const METER_BUCKET = "meter-photos";

function safe(text: string): string {
  return text
    .replace(/₹/g, "Rs.")
    .replace(/[–—]/g, "-")
    .replace(/[^\x20-\x7E]/g, "");
}

function wrap(text: string, max: number): string[] {
  const words = safe(text).split(/\s+/);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    if (!cur) cur = w;
    else if (`${cur} ${w}`.length <= max) cur += ` ${w}`;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

function sanitizePart(s: string): string {
  return (s || "file").replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").trim().slice(0, 80) || "file";
}

async function bytesFor(doc: RequiredDoc): Promise<{ bytes: Uint8Array; name: string; mime: string } | null> {
  try {
    if (!doc.file_path) return null;
    let blob: Blob | null = null;
    if (doc.source === "app_form") {
      blob = await downloadBucketFile(doc.file_path, METER_BUCKET);
    } else {
      blob = await downloadBucketFile(doc.file_path, BILLING_DOCS_BUCKET);
    }
    if (!blob) return null;
    const buf = await blob.arrayBuffer();
    const name =
      doc.doc?.file_name ||
      (doc.source === "app_form" ? `${doc.doc_type}_form.jpg` : `${doc.doc_type}.jpg`);
    const mime = doc.mime_type ?? blob.type ?? "image/jpeg";
    return { bytes: new Uint8Array(buf), name, mime };
  } catch {
    return null;
  }
}

function isPdf(mime: string, name: string): boolean {
  return mime === "application/pdf" || /\.pdf$/i.test(name);
}

async function addImagePage(
  pdf: PDFDocument,
  font: PDFFont,
  bold: PDFFont,
  doc: RequiredDoc,
  bytes: Uint8Array,
  mime: string,
  name: string,
): Promise<boolean> {
  let image;
  try {
    if (mime.includes("png") || /\.png$/i.test(name)) {
      image = await pdf.embedPng(bytes);
    } else {
      image = await pdf.embedJpg(bytes);
    }
  } catch {
    return false;
  }
  const page = pdf.addPage([595.28, 841.89]);
  const { width, height } = page.getSize();
  page.drawText(safe(doc.label || docTypeLabel(doc.doc_type)), {
    x: 36,
    y: height - 36,
    size: 11,
    font: bold,
    color: rgb(0.12, 0.22, 0.39),
  });
  page.drawText(
    safe(`${doc.item_code} - ${doc.site_name}${doc.flat_label ? ` - Flat ${doc.flat_label}` : ""}`),
    { x: 36, y: height - 52, size: 9, font, color: rgb(0.35, 0.35, 0.35) },
  );
  const maxW = width - 72;
  const maxH = height - 140;
  const scale = Math.min(maxW / image.width, maxH / image.height, 1);
  const w = image.width * scale;
  const h = image.height * scale;
  page.drawImage(image, {
    x: (width - w) / 2,
    y: 48 + (maxH - h) / 2,
    width: w,
    height: h,
  });
  page.drawText(safe(name), {
    x: 36,
    y: 26,
    size: 7,
    font,
    color: rgb(0.55, 0.55, 0.55),
  });
  return true;
}

async function addPdfDoc(pdf: PDFDocument, font: PDFFont, bold: PDFFont, doc: RequiredDoc, bytes: Uint8Array, name: string) {
  const cover = pdf.addPage([595.28, 841.89]);
  const h = cover.getSize().height;
  cover.drawText("Supporting document - PDF", { x: 36, y: h - 40, size: 13, font: bold, color: rgb(0.12, 0.22, 0.39) });
  cover.drawText(safe(doc.label || docTypeLabel(doc.doc_type)), { x: 36, y: h - 60, size: 11, font: bold });
  cover.drawText(safe(`${doc.item_code} - ${doc.site_name}${doc.flat_label ? ` - Flat ${doc.flat_label}` : ""}`), {
    x: 36,
    y: h - 78,
    size: 10,
    font,
  });
  cover.drawText(safe(`File: ${name}`), { x: 36, y: h - 94, size: 9, font, color: rgb(0.4, 0.4, 0.4) });
  try {
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const pages = await pdf.copyPages(src, src.getPageIndices());
    for (const p of pages) pdf.addPage(p);
  } catch {
    cover.drawText("Could not embed this PDF - original is included in the ZIP.", { x: 36, y: h - 130, size: 10, font });
  }
}

export interface AnnexureResult {
  pdf: Blob;
  zip: Blob;
  included: number;
  missing: number;
  skipped: string[];
}

export async function buildBillAnnexure(args: {
  contract: BillingContract;
  bill: BillingBill;
  requiredDocs: RequiredDoc[];
}): Promise<AnnexureResult> {
  const { contract, bill, requiredDocs } = args;
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const zip = new JSZip();
  const indexLines: string[] = [];
  const skipped: string[] = [];
  let included = 0;

  // Cover / index pages
  let page: PDFPage = pdf.addPage([595.28, 841.89]);
  let y = page.getSize().height - 50;
  const drawLine = (text: string, opts: { size?: number; useBold?: boolean; color?: [number, number, number]; gap?: number } = {}) => {
    const lines = wrap(text, 96);
    for (const line of lines) {
      if (y < 60) {
        page = pdf.addPage([595.28, 841.89]);
        y = page.getSize().height - 50;
      }
      page.drawText(line, {
        x: 40,
        y,
        size: opts.size ?? 10,
        font: opts.useBold ? bold : font,
        color: rgb(...(opts.color ?? [0.1, 0.1, 0.1])),
      });
      y -= (opts.size ?? 10) + 3;
    }
    y -= opts.gap ?? 4;
  };

  drawLine("CLAIMS SUPPORTING DOCUMENTS ANNEXURE", { size: 16, useBold: true, color: [0.12, 0.22, 0.39], gap: 8 });
  drawLine(`${contract.name}  |  ${bill.ra_no}`, { size: 12, useBold: true, gap: 2 });
  drawLine(`Measurement period: ${prettyPeriod(bill.period_start, bill.period_end)}`, { gap: 2 });
  drawLine(`Contractor: ${contract.contractor_name ?? ""}`, { gap: 2 });
  drawLine(`LOA / FOA: ${contract.loa_text ?? ""}`, { gap: 2 });
  drawLine(`Status: ${bill.status.toUpperCase()}`, { gap: 10 });
  drawLine("INDEX", { size: 11, useBold: true, gap: 2 });
  drawLine(
    `Required: ${requiredDocs.length}   Attached: ${requiredDocs.filter((d) => d.satisfied).length}   Missing: ${
      requiredDocs.filter((d) => !d.satisfied).length
    }`,
    { gap: 6 },
  );
  let idx = 0;
  for (const d of requiredDocs) {
    idx++;
    const status = d.satisfied ? (d.source === "app_form" ? "Linked app GAIL form" : "Attached") : "MISSING";
    drawLine(
      `${String(idx).padStart(2, "0")}. [${d.item_code}] ${d.site_name}${d.flat_label ? ` / ${d.flat_label}` : ""} - ${
        d.label || docTypeLabel(d.doc_type)
      } - ${status}`,
      { size: 9, gap: 1 },
    );
  }

  // Documents in measurement-sheet/item order (same order as requiredDocs, which follows claim order)
  for (const d of requiredDocs) {
    if (!d.satisfied) continue;
    const loaded = await bytesFor(d);
    if (!loaded) {
      skipped.push(`${d.item_code} ${d.site_name} ${d.flat_label ?? ""} - ${d.label} (file not found)`);
      continue;
    }
    const { bytes, name, mime } = loaded;
    // add to ZIP
    const folder = `${sanitizePart(d.item_code)}/${sanitizePart(d.site_name)}/${sanitizePart(
      d.flat_label ?? `entry-${d.work_entry_id?.slice(0, 8) ?? "site"}`,
    )}`;
    zip.file(`${folder}/${sanitizePart(d.doc_type)}_${sanitizePart(name)}`, bytes);
    indexLines.push(
      `${folder}/${d.doc_type}_${name} | ${d.label} | ${d.site_name} | ${d.flat_label ?? "Entry"} | ${
        d.source === "app_form" ? "linked from app" : "uploaded"
      }`,
    );
    let ok = false;
    if (isPdf(mime, name)) {
      await addPdfDoc(pdf, font, bold, d, bytes, name);
      ok = true;
    } else {
      ok = await addImagePage(pdf, font, bold, d, bytes, mime, name);
    }
    if (ok) included++;
    else skipped.push(`${d.item_code} ${d.site_name} ${d.flat_label ?? ""} - ${d.label} (unsupported image format)`);
  }

  indexLines.unshift(
    `${bill.ra_no} - ${contract.name} - ${prettyPeriod(bill.period_start, bill.period_end)} - ${prettyDate(
      new Date().toISOString(),
    )}`,
    `Included: ${included}  Missing: ${requiredDocs.filter((d) => !d.satisfied).length}  Skipped: ${skipped.length}`,
    "",
  );
  if (skipped.length) {
    indexLines.push("", "Skipped:", ...skipped.map((s) => `- ${s}`));
  }
  zip.file("INDEX.txt", indexLines.join("\r\n"));

  const pdfBytes = await pdf.save();
  const zipBlob = await zip.generateAsync({ type: "blob", compression: "DEFLATE" });
  return {
    pdf: new Blob([pdfBytes as unknown as BlobPart], { type: "application/pdf" }),
    zip: zipBlob,
    included,
    missing: requiredDocs.filter((d) => !d.satisfied).length,
    skipped,
  };
}

export function annexurePdfName(contract: BillingContract, bill: BillingBill): string {
  return `${bill.ra_no}_${contract.work_type}_Claims_Annexure.pdf`;
}

export function annexureZipName(contract: BillingContract, bill: BillingBill): string {
  return `${bill.ra_no}_${contract.work_type}_Supporting_Documents.zip`;
}
