import { requireClient } from "./supabase";
import { compressImage } from "./meters";
import type {
  BillingBill,
  BillingClaimLine,
  BillingDocument,
  BillingItem,
  BillingStage,
  BillingWorkEntry,
  WorkEntryDetails,
} from "./billing";
import type { BillTotals } from "./billing";

export const BILLING_DOCS_BUCKET = "billing-docs";
export const BILLING_EXPORTS_BUCKET = "billing-exports";

export async function billingSync(): Promise<void> {
  const client = requireClient();
  const { error } = await client.rpc("billing_sync");
  if (error) throw error;
}

/** Owner-only off-cycle close: current open draft becomes ready, next draft opens. */
export async function closePeriodNow(contractKey: string): Promise<void> {
  const client = requireClient();
  const { error } = await client.rpc("billing_close_period_now", { p_contract: contractKey });
  if (error) throw error;
}

export interface CreateEntryInput {
  contract_key: string;
  bill_id: string;
  location_id: string | null;
  item: BillingItem;
  work_date: string;
  qty: number;
  inspection_report_no: string | null;
  remarks: string | null;
  source: "manual" | "flat" | "auto";
  details: WorkEntryDetails | null;
  profileId: string;
  stages: BillingStage[];
}

export async function createWorkEntryWithClaims(input: CreateEntryInput): Promise<BillingWorkEntry> {
  const client = requireClient();
  const { data: entry, error: entryErr } = await client
    .from("billing_work_entries")
    .insert({
      contract_key: input.contract_key,
      bill_id: input.bill_id,
      location_id: input.location_id,
      item_id: input.item.id,
      work_date: input.work_date,
      qty: input.qty,
      uom: input.item.uom,
      inspection_report_no: input.inspection_report_no,
      remarks: input.remarks,
      source: input.source,
      details: input.details,
      created_by: input.profileId,
    })
    .select("*")
    .single();
  if (entryErr) throw entryErr;

  const claims = input.stages.map((stage) => ({
    contract_key: input.contract_key,
    bill_id: input.bill_id,
    entry_id: (entry as BillingWorkEntry).id,
    item_id: input.item.id,
    stage_id: stage.id,
    location_id: input.location_id,
    work_date: input.work_date,
    qty: input.qty,
    rate: Number(stage.payable_rate),
    amount: input.qty * Number(stage.payable_rate),
    created_by: input.profileId,
  }));
  const { error: claimErr } = await client.from("billing_claim_lines").insert(claims);
  if (claimErr) {
    await client.from("billing_work_entries").delete().eq("id", (entry as BillingWorkEntry).id);
    throw claimErr;
  }
  return entry as BillingWorkEntry;
}

export async function addClaimsToOpenBill(input: {
  contract_key: string;
  bill_id: string;
  entry: BillingWorkEntry;
  stages: { stage: BillingStage; qty: number }[];
  location_id: string | null;
  profileId: string;
}): Promise<void> {
  const client = requireClient();
  const rows = input.stages.map(({ stage, qty }) => ({
    contract_key: input.contract_key,
    bill_id: input.bill_id,
    entry_id: input.entry.id,
    item_id: input.entry.item_id,
    stage_id: stage.id,
    location_id: input.location_id ?? input.entry.location_id,
    work_date: input.entry.work_date,
    qty,
    rate: Number(stage.payable_rate),
    amount: qty * Number(stage.payable_rate),
    created_by: input.profileId,
  }));
  const { error } = await client.from("billing_claim_lines").insert(rows);
  if (error) throw error;
}

export async function deleteClaimLine(id: string): Promise<void> {
  const client = requireClient();
  const { error } = await client.from("billing_claim_lines").delete().eq("id", id);
  if (error) throw error;
}

export async function deleteWorkEntry(id: string): Promise<void> {
  const client = requireClient();
  const { error } = await client.from("billing_work_entries").delete().eq("id", id);
  if (error) throw error;
}

/** Remove an auto-added entry from this bill and remember the exclusion so sync won't re-add it. */
export async function removeAutoEntry(input: {
  entry: BillingWorkEntry;
  billId: string;
  contractKey: string;
  profileId: string;
}): Promise<void> {
  const client = requireClient();
  const rows = (input.entry.details?.rows ?? [])
    .filter((r) => r.flat_id)
    .map((r) => ({
      contract_key: input.contractKey,
      bill_id: input.billId,
      item_id: input.entry.item_id,
      flat_id: r.flat_id,
      created_by: input.profileId,
    }));
  if (rows.length > 0) {
    const { error: exErr } = await client
      .from("billing_auto_exclusions")
      .upsert(rows, { onConflict: "bill_id,item_id,flat_id" });
    if (exErr) throw exErr;
  }
  const { error } = await client.from("billing_work_entries").delete().eq("id", input.entry.id);
  if (error) throw error;
}

export async function setBillExcelPath(
  billId: string,
  path: string,
  generatedAt: string,
): Promise<void> {
  const client = requireClient();
  const { error } = await client
    .from("billing_bills")
    .update({ excel_path: path, excel_generated_at: generatedAt })
    .eq("id", billId);
  if (error) throw error;
}

export async function finaliseBillDb(input: {
  bill: BillingBill;
  totals: BillTotals;
  snapshot: Record<string, unknown>;
  submission_date: string;
  invoice_no: string;
  gst_invoice_no: string;
  profileId: string;
}): Promise<BillingBill> {
  const client = requireClient();
  const { data, error } = await client
    .from("billing_bills")
    .update({
      status: "finalised",
      submission_date: input.submission_date,
      invoice_no: input.invoice_no,
      gst_invoice_no: input.gst_invoice_no,
      taxable: input.totals.taxable,
      gst: input.totals.gst,
      gross: input.totals.gross,
      deductions: input.totals.recoveries,
      net: input.totals.net,
      previous_taxable: input.totals.prevTaxable,
      cumulative_taxable: input.totals.cumulativeTaxable,
      amount_in_words: input.totals.amountInWords,
      snapshot: input.snapshot,
      finalised_at: new Date().toISOString(),
      finalised_by: input.profileId,
    })
    .eq("id", input.bill.id)
    .select("*")
    .single();
  if (error) throw error;
  return data as BillingBill;
}

export async function markBillSentDb(billId: string): Promise<void> {
  const client = requireClient();
  const { error } = await client.from("billing_bills").update({ status: "sent" }).eq("id", billId);
  if (error) throw error;
}

/* ------------------------------------------------------------------ */
/* Documents                                                          */
/* ------------------------------------------------------------------ */

export interface UploadDocInput {
  contract_key: string;
  doc_type: string;
  location_id: string | null;
  item_id: string | null;
  work_entry_id: string | null;
  flat_id: string | null;
  file: File;
  signed_date: string | null;
  notes: string | null;
  profileId: string;
}

export async function uploadBillingDocument(input: UploadDocInput): Promise<BillingDocument> {
  const client = requireClient();
  const isPdf = input.file.type === "application/pdf" || /\.pdf$/i.test(input.file.name);
  const isPng = input.file.type === "image/png";
  let blob: Blob = input.file;
  let ext = isPdf ? "pdf" : isPng ? "png" : "jpg";
  let mime = isPdf ? "application/pdf" : isPng ? "image/png" : "image/jpeg";
  if (!isPdf) {
    try {
      blob = await compressImage(input.file, 2000, 0.82);
      ext = "jpg";
      mime = "image/jpeg";
    } catch {
      blob = input.file;
      mime = input.file.type || mime;
    }
  }
  const uid =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const path = `${input.contract_key}/${input.location_id ?? "site"}/${input.doc_type}/${uid}.${ext}`;
  const { error: upErr } = await client.storage
    .from(BILLING_DOCS_BUCKET)
    .upload(path, blob, { contentType: mime, upsert: false });
  if (upErr) throw upErr;
  const { data, error } = await client
    .from("billing_documents")
    .insert({
      contract_key: input.contract_key,
      doc_type: input.doc_type,
      location_id: input.location_id,
      item_id: input.item_id,
      work_entry_id: input.work_entry_id,
      flat_id: input.flat_id,
      file_path: path,
      file_name: input.file.name,
      mime_type: mime,
      size_bytes: blob.size,
      signed_date: input.signed_date,
      notes: input.notes,
      uploaded_by: input.profileId,
    })
    .select("*")
    .single();
  if (error) {
    await client.storage.from(BILLING_DOCS_BUCKET).remove([path]);
    throw error;
  }
  return data as BillingDocument;
}

export async function deleteBillingDocument(doc: BillingDocument): Promise<void> {
  const client = requireClient();
  const { error } = await client.from("billing_documents").delete().eq("id", doc.id);
  if (error) throw error;
  await client.storage.from(BILLING_DOCS_BUCKET).remove([doc.file_path]);
}

export async function signedDocUrl(
  path: string,
  bucket: string = BILLING_DOCS_BUCKET,
): Promise<string | null> {
  const client = requireClient();
  const { data, error } = await client.storage.from(bucket).createSignedUrl(path, 3600);
  if (error || !data) return null;
  return data.signedUrl;
}

export async function downloadBucketFile(
  path: string,
  bucket: string = BILLING_DOCS_BUCKET,
): Promise<Blob | null> {
  const client = requireClient();
  const { data, error } = await client.storage.from(bucket).download(path);
  if (error || !data) return null;
  return data;
}

export async function uploadExportFile(
  contractKey: string,
  bill: BillingBill,
  name: string,
  blob: Blob,
  mime: string,
): Promise<string> {
  const client = requireClient();
  const path = `${contractKey}/${bill.ra_no}/${name}`;
  const { error } = await client.storage
    .from(BILLING_EXPORTS_BUCKET)
    .upload(path, blob, { contentType: mime, upsert: true });
  if (error) throw error;
  return path;
}

export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export async function clearClaimLinesForBill(billId: string): Promise<void> {
  const client = requireClient();
  const { error } = await client.from("billing_claim_lines").delete().eq("bill_id", billId);
  if (error) throw error;
}

export type { BillingClaimLine };
