import type { MeterRecord, SiteFlat } from "./types";

/* ------------------------------------------------------------------ */
/* Types                                                              */
/* ------------------------------------------------------------------ */

export type BillingBillStatus = "open" | "ready" | "finalised" | "sent" | "revised";

export interface BillingContract {
  id: string;
  key: string;
  name: string;
  work_type: string;
  contractor_name: string | null;
  project_name: string | null;
  pan_no: string | null;
  gstin: string | null;
  ggl_gstin: string | null;
  place_of_supply: string | null;
  place_from: string | null;
  sac_code: string | null;
  client_name: string | null;
  consultant_name: string | null;
  loa_text: string | null;
  contractor_sign_name: string | null;
  aop_invoice_prefix: string | null;
  gst_invoice_prefix: string | null;
  cgst_rate: number;
  sgst_rate: number;
  igst_rate: number;
  income_tax_rate: number;
  labour_cess_rate: number;
  gst_tds_rate: number;
  opening_contract_value: number;
  opening_taxable: number;
  opening_gst: number;
  opening_gross: number;
  opening_deductions: number;
  opening_net: number;
  template_key: string | null;
  active: boolean;
}

export interface BillingItem {
  id: string;
  contract_key: string;
  code: string;
  title: string;
  short_title: string | null;
  description: string | null;
  group_label: string | null;
  uom: string | null;
  base_rate: number | null;
  flat_source: "count" | "gi_length" | "mlc_length" | null;
  sort_order: number;
  active: boolean;
  claim_timing?: string | null;
  contract_end_qty?: number | null;
  contract_end_note?: string | null;
}

export interface BillingStage {
  id: string;
  contract_key: string;
  item_id: string;
  code: string;
  stage_no: string | null;
  percent: number;
  percent_label: string;
  description: string | null;
  uom: string | null;
  base_rate: number | null;
  payable_rate: number;
  aop_row: number | null;
  sort_order: number;
  active: boolean;
  is_retention: boolean;
}

export interface BillingOpeningStage {
  id: string;
  contract_key: string;
  item_id: string;
  stage_id: string;
  measured_qty: number;
  claimed_qty: number;
  claimed_amount: number;
}

export interface BillingBill {
  id: string;
  contract_key: string;
  ra_seq: number;
  ra_no: string;
  period_start: string;
  period_end: string;
  status: BillingBillStatus;
  submission_date: string | null;
  invoice_no: string | null;
  gst_invoice_no: string | null;
  taxable: number;
  gst: number;
  gross: number;
  deductions: number;
  net: number;
  previous_taxable: number;
  cumulative_taxable: number;
  amount_in_words: string | null;
  snapshot: Record<string, unknown> | null;
  excel_path: string | null;
  excel_generated_at: string | null;
  finalised_at: string | null;
  finalised_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface FlatDetailRow {
  flat_id: string;
  house_no: string;
  address?: string | null;
  bp_no?: string | null;
  meter_no?: string | null;
  meter_make?: string | null;
  meter_side?: string | null;
  qty: number;
  date?: string | null;
  inspection_report_no?: string | null;
}

export interface WorkEntryDetails {
  rows?: FlatDetailRow[];
}

export interface BillingWorkEntry {
  id: string;
  contract_key: string;
  bill_id: string;
  location_id: string | null;
  item_id: string;
  work_date: string;
  qty: number;
  uom: string | null;
  inspection_report_no: string | null;
  remarks: string | null;
  source: string;
  details: WorkEntryDetails | null;
  created_by: string | null;
  created_at: string;
}

export interface BillingClaimLine {
  id: string;
  contract_key: string;
  bill_id: string;
  entry_id: string;
  item_id: string;
  stage_id: string;
  location_id: string | null;
  work_date: string | null;
  qty: number;
  rate: number;
  amount: number;
  created_by: string | null;
  created_at: string;
}

export interface BillingDocumentRule {
  id: string;
  contract_key: string;
  item_id: string;
  doc_type: string;
  scope: "flat" | "entry";
  required: boolean;
  label: string;
  sort_order: number;
}

export interface BillingDocument {
  id: string;
  contract_key: string;
  doc_type: string;
  location_id: string | null;
  item_id: string | null;
  work_entry_id: string | null;
  flat_id: string | null;
  file_path: string;
  file_name: string | null;
  mime_type: string | null;
  size_bytes: number | null;
  signed_date: string | null;
  notes: string | null;
  uploaded_by: string | null;
  created_at: string;
}

export interface BillingOpeningRow {
  id: string;
  contract_key: string;
  item_code: string | null;
  stage_code: string | null;
  site_alias: string | null;
  house_no: string | null;
  bp_no: string | null;
  meter_no: string | null;
  qty: number | null;
  work_date: string | null;
  inspection_report_no: string | null;
  row_data?: Record<string, unknown> | null;
}

export interface BillingSiteAlias {
  id: string;
  contract_key: string;
  location_id: string;
  alias: string;
}

export interface BillingBillSite {
  id: string;
  contract_key: string;
  bill_id: string;
  location_id: string;
  created_by: string | null;
  created_at: string;
}

export interface BillingLocation {
  id: string;
  name: string;
  address: string | null;
  active: boolean;
}

/* ------------------------------------------------------------------ */
/* Formatting helpers                                                 */
/* ------------------------------------------------------------------ */

export const num = (v: unknown): number => {
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

export const pad2 = (v: string | number): string => String(v).padStart(2, "0");

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function prettyDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const s = String(iso).slice(0, 10);
  const [y, m, d] = s.split("-").map(Number);
  if (!y || !m || !d) return "—";
  return `${pad2(d)}-${MONTHS[m - 1]}-${y}`;
}

export function prettyPeriod(start: string, end: string): string {
  return `${prettyDate(start)} to ${prettyDate(end)}`;
}

export function inr(v: number, decimals = 2): string {
  return `₹${num(v).toLocaleString("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function plainMoney(v: number, decimals = 2): string {
  return num(v).toLocaleString("en-IN", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

const ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function below100(n: number): string {
  if (n < 20) return ONES[n];
  return `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`;
}

function below1000(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return `${h ? `${ONES[h]} Hundred` : ""}${h && r ? " " : ""}${r ? below100(r) : ""}`;
}

/** Indian numbering: crore / lakh / thousand. */
export function numberToWordsIndian(value: number): string {
  let n = Math.round(Math.abs(value));
  if (n === 0) return "Zero Rupees Only";
  const parts: string[] = [];
  const crore = Math.floor(n / 10000000);
  n %= 10000000;
  const lakh = Math.floor(n / 100000);
  n %= 100000;
  const thousand = Math.floor(n / 1000);
  n %= 1000;
  const rest = n;
  if (crore) parts.push(`${below1000(crore)} Crore`);
  if (lakh) parts.push(`${below100(lakh)} Lakh`);
  if (thousand) parts.push(`${below100(thousand)} Thousand`);
  if (rest) parts.push(below1000(rest));
  return `${parts.join(" ")} Rupees Only`;
}

export function statusLabel(status: BillingBillStatus): string {
  switch (status) {
    case "open":
      return "Draft · open";
    case "ready":
      return "Ready to finalise";
    case "finalised":
      return "Finalised";
    case "sent":
      return "Sent";
    default:
      return "Revised";
  }
}

export function statusTone(status: BillingBillStatus): string {
  switch (status) {
    case "open":
      return "bg-amber-50 text-amber-800";
    case "ready":
      return "bg-orange-50 text-orange-700";
    case "finalised":
      return "bg-emerald-50 text-emerald-700";
    case "sent":
      return "bg-sky-50 text-sky-700";
    default:
      return "bg-violet-50 text-violet-700";
  }
}

export function shortTitle(item: Pick<BillingItem, "short_title" | "code" | "title">): string {
  const st = (item.short_title ?? "").trim();
  if (st) return st;
  const t = item.title.replace(/\s+/g, " ").trim();
  const head = t.split(":")[0];
  return (head.length >= 10 ? head : t).slice(0, 70);
}

export function docTypeLabel(type: string): string {
  switch (type) {
    case "job_card":
      return "Meter job card (GAIL signed)";
    case "gail_form":
      return "GAIL form (customer signed)";
    case "pe_drawing":
      return "Pipeline drawing (GAIL signed)";
    case "gi_drawing":
      return "GI commissioning drawing";
    case "hdd_graph":
      return "HDD graph chart";
    case "hdd_depth":
      return "HDD depth chart";
    default:
      return type.replace(/_/g, " ");
  }
}

/** Short label for a percentage chip (e.g. "Installation", "Testing"). */
export function stageShortLabel(stage: BillingStage): string {
  const d = (stage.description ?? "").replace(/\s+/g, " ").trim();
  const low = d.toLowerCase();
  if (/submission of all documents|closure of contract|final bill|as[ -]?built/.test(low))
    return "Documents";
  if (/testing/.test(low)) return "Testing";
  if (/pre[ -]?commission/.test(low)) return "Pre-commissioning";
  if (/commissioning/.test(low)) return "Commissioning";
  if (/survey|site visit/.test(low)) return "Site survey";
  if (/excavation/.test(low)) return "Excavation";
  if (/restor/.test(low)) return "Restoration";
  if (/liasioning|liaisoning/.test(low)) return "Liaisoning";
  if (/testing of network/.test(low)) return "Testing";
  if (/supply|installation|fixing/.test(low)) return "Installation";
  const stripped = d.replace(/^[\d.%\s–-]+/, "");
  const words = stripped.split(" ").slice(0, 4).join(" ");
  return words || `${stage.percent_label} claim`;
}

/* ------------------------------------------------------------------ */
/* Bill calculation                                                   */
/* ------------------------------------------------------------------ */

export interface BillStageRow {
  item: BillingItem;
  stage: BillingStage;
  C: number;
  H: number;
  I: number;
  J: number;
  K: number;
  L: number;
  M: number;
  N: number;
}

export interface BillItemModel {
  item: BillingItem;
  rows: BillStageRow[];
  C: number;
  H: number;
  J: number;
  L: number;
  M: number;
  N: number;
  hasActivity: boolean;
}

export interface BillTotals {
  contractValue: number;
  retentionHeld: number;
  prevTaxable: number;
  taxable: number;
  cumulativeTaxable: number;
  prevGst: number;
  gst: number;
  cumulativeGst: number;
  prevGross: number;
  gross: number;
  cumulativeGross: number;
  prevRecoveries: number;
  recoveries: number;
  cumulativeRecoveries: number;
  prevNet: number;
  net: number;
  cumulativeNet: number;
  incomeTax: number;
  labourCess: number;
  gstTds: number;
  prevIncomeTax: number;
  prevLabourCess: number;
  prevGstTds: number;
  amountInWords: string;
}

export interface BillModel {
  contract: BillingContract;
  bill: BillingBill;
  baseline: boolean;
  rows: BillStageRow[];
  items: BillItemModel[];
  totals: BillTotals;
}

export function computeBillModel(args: {
  contract: BillingContract;
  bill: BillingBill;
  items: BillingItem[];
  stages: BillingStage[];
  openingStages: BillingOpeningStage[];
  bills: BillingBill[];
  entries: BillingWorkEntry[];
  claimLines: BillingClaimLine[];
}): BillModel {
  const { contract, bill, items, stages, openingStages, bills, entries, claimLines } = args;
  const contractKey = contract.key;
  const baseline = bill.ra_seq === 1;

  const itemById = new Map(items.filter((i) => i.contract_key === contractKey).map((i) => [i.id, i]));
  const contractStages = stages.filter((s) => s.contract_key === contractKey);
  const contractBills = bills.filter((b) => b.contract_key === contractKey);
  const billSeq = new Map(contractBills.map((b) => [b.id, b.ra_seq]));

  const openingByStage = new Map(
    openingStages.filter((o) => o.contract_key === contractKey).map((o) => [o.stage_id, o]),
  );
  const openingMeasuredByItem = new Map<string, number>();
  for (const o of openingStages.filter((x) => x.contract_key === contractKey)) {
    openingMeasuredByItem.set(o.item_id, Math.max(openingMeasuredByItem.get(o.item_id) ?? 0, num(o.measured_qty)));
  }

  const priorFinalIds = new Set(
    contractBills
      .filter(
        (b) =>
          b.ra_seq < bill.ra_seq &&
          b.ra_seq > 1 &&
          (b.status === "finalised" || b.status === "sent" || b.status === "revised"),
      )
      .map((b) => b.id),
  );

  const claims = claimLines.filter((c) => c.contract_key === contractKey);
  const priorQty = new Map<string, number>();
  const priorAmt = new Map<string, number>();
  const thisQty = new Map<string, number>();
  const thisAmt = new Map<string, number>();
  for (const c of claims) {
    if (c.bill_id === bill.id) {
      thisQty.set(c.stage_id, (thisQty.get(c.stage_id) ?? 0) + num(c.qty));
      thisAmt.set(c.stage_id, (thisAmt.get(c.stage_id) ?? 0) + num(c.amount));
    } else if (priorFinalIds.has(c.bill_id)) {
      priorQty.set(c.stage_id, (priorQty.get(c.stage_id) ?? 0) + num(c.qty));
      priorAmt.set(c.stage_id, (priorAmt.get(c.stage_id) ?? 0) + num(c.amount));
    }
  }

  const measuredEntries = new Map<string, number>();
  for (const e of entries) {
    if (e.contract_key !== contractKey) continue;
    if (e.source === "baseline") continue;
    const seq = billSeq.get(e.bill_id) ?? 0;
    if (seq <= bill.ra_seq) {
      measuredEntries.set(e.item_id, (measuredEntries.get(e.item_id) ?? 0) + num(e.qty));
    }
  }

  const rows: BillStageRow[] = [];
  for (const stage of contractStages) {
    const item = itemById.get(stage.item_id);
    if (!item) continue;
    const open = openingByStage.get(stage.id);
    const rate = num(stage.payable_rate);
    const C = (openingMeasuredByItem.get(item.id) ?? 0) + (measuredEntries.get(item.id) ?? 0);
    const H = rate * C;
    let I: number;
    let J: number;
    let L: number;
    let M: number;
    if (baseline) {
      I = 0;
      J = num(open?.claimed_qty);
      L = 0;
      M = num(open?.claimed_amount);
    } else {
      I = num(open?.claimed_qty) + (priorQty.get(stage.id) ?? 0);
      J = thisQty.get(stage.id) ?? 0;
      L = num(open?.claimed_amount) + (priorAmt.get(stage.id) ?? 0);
      M = thisAmt.get(stage.id) ?? 0;
    }
    rows.push({ item, stage, C, H, I, J, K: I + J, L, M, N: L + M });
  }

  rows.sort(
    (a, b) =>
      (a.item.sort_order ?? 0) - (b.item.sort_order ?? 0) ||
      (a.stage.sort_order ?? 0) - (b.stage.sort_order ?? 0),
  );

  const itemModels = new Map<string, BillItemModel>();
  for (const row of rows) {
    let m = itemModels.get(row.item.id);
    if (!m) {
      m = { item: row.item, rows: [], C: row.C, H: 0, J: 0, L: 0, M: 0, N: 0, hasActivity: false };
      itemModels.set(row.item.id, m);
    }
    m.rows.push(row);
    m.H += row.H;
    m.J += row.J;
    m.L += row.L;
    m.M += row.M;
    m.N += row.N;
    m.C = Math.max(m.C, row.C);
    if (row.C > 0 || row.H > 0 || row.I > 0 || row.J > 0 || row.L > 0 || row.M > 0 || row.N > 0) {
      m.hasActivity = true;
    }
  }
  const itemList = [...itemModels.values()].sort(
    (a, b) => (a.item.sort_order ?? 0) - (b.item.sort_order ?? 0),
  );

  const sum = (fn: (r: BillStageRow) => number) => rows.reduce((s, r) => s + fn(r), 0);
  const contractValue = sum((r) => r.H);
  const retentionHeld = rows
    .filter((r) => r.stage.is_retention)
    .reduce((s, r) => s + Math.max(0, r.H - r.N), 0);
  const prevTaxable = sum((r) => r.L);
  const taxable = sum((r) => r.M);
  const cumulativeTaxable = sum((r) => r.N);

  const gstRate = num(contract.igst_rate) || 18;
  const itRate = num(contract.income_tax_rate);
  const cessRate = num(contract.labour_cess_rate);
  const tdsRate = num(contract.gst_tds_rate);

  const bucket = (t: number) => {
    const gst = (t * gstRate) / 100;
    const gross = t + gst;
    const incomeTax = (t * itRate) / 100;
    const labourCess = (gross * cessRate) / 100;
    const gstTds = (t * tdsRate) / 100;
    const recoveries = incomeTax + labourCess + gstTds;
    const net = gross - recoveries;
    return { gst, gross, incomeTax, labourCess, gstTds, recoveries, net };
  };
  const prev = bucket(prevTaxable);
  const cur = bucket(taxable);
  const cum = bucket(cumulativeTaxable);

  const totals: BillTotals = {
    contractValue,
    retentionHeld,
    prevTaxable,
    taxable,
    cumulativeTaxable,
    prevGst: prev.gst,
    gst: cur.gst,
    cumulativeGst: cum.gst,
    prevGross: prev.gross,
    gross: cur.gross,
    cumulativeGross: cum.gross,
    prevRecoveries: prev.recoveries,
    recoveries: cur.recoveries,
    cumulativeRecoveries: cum.recoveries,
    prevNet: prev.net,
    net: cur.net,
    cumulativeNet: cum.net,
    incomeTax: cur.incomeTax,
    labourCess: cur.labourCess,
    gstTds: cur.gstTds,
    prevIncomeTax: prev.incomeTax,
    prevLabourCess: prev.labourCess,
    prevGstTds: prev.gstTds,
    amountInWords: numberToWordsIndian(cur.net),
  };

  return { contract, bill, baseline, rows, items: itemList, totals };
}

/* ------------------------------------------------------------------ */
/* Documents required for a bill                                      */
/* ------------------------------------------------------------------ */

export interface RequiredDoc {
  key: string;
  contract_key: string;
  doc_type: string;
  label: string;
  scope: "flat" | "entry";
  location_id: string | null;
  item_id: string;
  item_code: string;
  item_title: string;
  work_entry_id: string | null;
  flat_id: string | null;
  flat_label: string | null;
  site_name: string;
  satisfied: boolean;
  source: "uploaded" | "app_form" | null;
  file_path: string | null;
  mime_type: string | null;
  doc: BillingDocument | null;
}

export function requiredDocsForBill(args: {
  bill: BillingBill;
  contractKey: string;
  rules: BillingDocumentRule[];
  claimLines: BillingClaimLine[];
  entries: BillingWorkEntry[];
  items: BillingItem[];
  locations: BillingLocation[];
  documents: BillingDocument[];
  siteAliases: BillingSiteAlias[];
  flats: SiteFlat[];
  records: MeterRecord[];
}): RequiredDoc[] {
  const {
    bill,
    contractKey,
    rules,
    claimLines,
    entries,
    items,
    locations,
    documents,
    siteAliases,
    flats,
    records,
  } = args;
  const itemById = new Map(items.map((i) => [i.id, i]));
  const entryById = new Map(entries.map((e) => [e.id, e]));
  const locName = new Map(locations.map((l) => [l.id, l.name]));
  const aliasByLoc = new Map(
    siteAliases.filter((a) => a.contract_key === contractKey).map((a) => [a.location_id, a.alias]),
  );
  const flatById = new Map(flats.map((f) => [f.id, f]));
  const recByFlat = new Map(records.map((r) => [r.site_flat_id, r]));
  const rulesByItem = new Map<string, BillingDocumentRule[]>();
  for (const r of rules) {
    if (r.contract_key !== contractKey || !r.required) continue;
    const list = rulesByItem.get(r.item_id) ?? [];
    list.push(r);
    rulesByItem.set(r.item_id, list);
  }

  const billClaims = claimLines.filter((c) => c.bill_id === bill.id);
  const entryIds = [...new Set(billClaims.map((c) => c.entry_id))];
  const docs = documents.filter((d) => d.contract_key === contractKey);
  const out = new Map<string, RequiredDoc>();

  const siteNameFor = (locId: string | null) =>
    locId ? aliasByLoc.get(locId) ?? locName.get(locId) ?? "Site" : "Site";

  const findUploaded = (pred: (d: BillingDocument) => boolean) => docs.find(pred) ?? null;

  for (const entryId of entryIds) {
    const entry = entryById.get(entryId);
    if (!entry) continue;
    // RA-01 baseline measurement was submitted on paper; its later stage claims
    // (e.g. final 5% closure) are not blocked by re-uploading those documents.
    if (entry.source === "baseline") continue;
    const item = itemById.get(entry.item_id);
    if (!item) continue;
    const itemRules = rulesByItem.get(entry.item_id) ?? [];
    if (itemRules.length === 0) continue;
    const rows = entry.details?.rows ?? [];
    const siteName = siteNameFor(entry.location_id);

    for (const rule of itemRules) {
      const label = rule.label || docTypeLabel(rule.doc_type);
      if (rule.scope === "flat" && rows.length > 0) {
        for (const row of rows) {
          const key = `${rule.doc_type}|flat|${row.flat_id}`;
          if (out.has(key)) continue;
          const uploaded = findUploaded(
            (d) => d.doc_type === rule.doc_type && d.flat_id === row.flat_id,
          );
          const rec = recByFlat.get(row.flat_id);
          const appForm =
            rule.doc_type === "gail_form" && rec?.form_photo_path ? rec.form_photo_path : null;
          const flat = flatById.get(row.flat_id);
          out.set(key, {
            key,
            contract_key: contractKey,
            doc_type: rule.doc_type,
            label,
            scope: "flat",
            location_id: entry.location_id,
            item_id: entry.item_id,
            item_code: item.code,
            item_title: item.title,
            work_entry_id: entry.id,
            flat_id: row.flat_id,
            flat_label: row.house_no || flat?.flat_number || "Flat",
            site_name: siteName,
            satisfied: !!uploaded || !!appForm,
            source: uploaded ? "uploaded" : appForm ? "app_form" : null,
            file_path: uploaded ? uploaded.file_path : appForm,
            mime_type: uploaded ? uploaded.mime_type : appForm ? "image/jpeg" : null,
            doc: uploaded,
          });
        }
        continue;
      }

      // Entry-level requirement (manual entry or rule scope 'entry'; also flat rules with no flat rows)
      const key = `${rule.doc_type}|entry|${entry.id}`;
      if (out.has(key)) continue;
      const linked = findUploaded(
        (d) =>
          d.doc_type === rule.doc_type &&
          (d.work_entry_id === entry.id ||
            (d.work_entry_id == null &&
              d.location_id != null &&
              d.location_id === entry.location_id)),
      );
      out.set(key, {
        key,
        contract_key: contractKey,
        doc_type: rule.doc_type,
        label,
        scope: "entry",
        location_id: entry.location_id,
        item_id: entry.item_id,
        item_code: item.code,
        item_title: item.title,
        work_entry_id: entry.id,
        flat_id: null,
        flat_label: null,
        site_name: siteName,
        satisfied: !!linked,
        source: linked ? "uploaded" : null,
        file_path: linked ? linked.file_path : null,
        mime_type: linked ? linked.mime_type : null,
        doc: linked,
      });
    }
  }
  return [...out.values()];
}

/* ------------------------------------------------------------------ */
/* Flat eligibility for LMC flat-based items                          */
/* ------------------------------------------------------------------ */

export interface EligibleFlat {
  flat: SiteFlat;
  record: MeterRecord;
  qty: number;
  detail: FlatDetailRow;
}

export interface EligibleFlatsArgs {
  contractKey: string;
  item: BillingItem;
  locationId: string;
  locationName: string;
  alias: string;
  flats: SiteFlat[];
  records: MeterRecord[];
  openingRows: BillingOpeningRow[];
  entries: BillingWorkEntry[];
}

/** Flats at this site that are ready and not already claimed for this item. */
export function eligibleFlatsForItem(args: EligibleFlatsArgs): EligibleFlat[] {
  const { contractKey, item, locationId, locationName, alias, flats, records, openingRows, entries } =
    args;
  const recByFlat = new Map(records.map((r) => [r.site_flat_id, r]));
  const src = item.flat_source;
  if (!src) return [];

  const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
  const normAlias = norm(alias);
  const normLoc = norm(locationName);

  // Full-LMC meter kit items follow the baseline domestic-meter list (item 17):
  // some kit sheets did not carry a house column, so their own opening rows are empty.
  const kitCount = new Set(["17", "18.a", "19.a", "20", "27"]);
  const baselineItemCodes = kitCount.has(item.code) ? [item.code, "17"] : [item.code];
  const baselineRows = openingRows.filter(
    (r) =>
      r.contract_key === contractKey &&
      baselineItemCodes.includes(r.item_code ?? "") &&
      (norm(r.site_alias) === normAlias || norm(r.site_alias) === normLoc),
  );
  const baselineHouses = new Set(baselineRows.map((r) => norm(r.house_no)).filter(Boolean));
  const baselineBps = new Set(baselineRows.map((r) => norm(r.bp_no)).filter(Boolean));

  const claimedFlatIds = new Set<string>();
  for (const e of entries) {
    if (e.contract_key !== contractKey || e.item_id !== item.id) continue;
    for (const row of e.details?.rows ?? []) {
      if (row.flat_id) claimedFlatIds.add(row.flat_id);
    }
  }

  const domesticOnlyCodes = new Set(["17", "18.a", "19.a", "26", "13.2.a"]);
  const commercialOnlyCodes = new Set(["23", "24", "19.c", "13.2.c"]);

  const out: EligibleFlat[] = [];
  for (const flat of flats) {
    if (!flat.active || flat.location_id !== locationId) continue;
    if (claimedFlatIds.has(flat.id)) continue;
    const rec = recByFlat.get(flat.id);
    if (!rec) continue;
    const house = norm(flat.flat_number);
    const bp = norm(flat.bp_number);
    if ((house && baselineHouses.has(house)) || (bp && baselineBps.has(bp))) continue;

    // Domestic flats use the domestic kit; commercial/industrial flats use commercial items.
    const isCommercial = (flat.connection_type ?? "domestic") !== "domestic";
    if (isCommercial && domesticOnlyCodes.has(item.code)) continue;
    if (!isCommercial && commercialOnlyCodes.has(item.code)) continue;

    const meterDone = !!rec.meter_piping_done_at && flat.work_scope !== "conversion_only";
    const conversionDone = !!rec.conversion_done_at;

    let qty: number | null = null;
    if (src === "gi_length") {
      if (!meterDone) continue;
      const len = num(rec.gi_pipe_length_m);
      if (len <= 0) continue;
      qty = len;
    } else if (src === "mlc_length") {
      if (!meterDone) continue;
      const len = num(rec.mlc_pipe_length_m);
      if (len <= 0) continue;
      qty = len;
    } else {
      const isConversion = item.code === "26";
      if (isConversion) {
        if (!conversionDone) continue;
      } else {
        // everything else in the domestic full-LMC kit follows meter/piping sign-off
        if (!meterDone) continue;
      }
      qty = 1;
    }

    const detail: FlatDetailRow = {
      flat_id: flat.id,
      house_no: flat.flat_number,
      address: alias || locationName,
      bp_no: flat.bp_number,
      meter_no: rec.meter_reading,
      meter_make: rec.meter_make,
      meter_side: rec.meter_side,
      qty,
      date: rec.work_date ?? null,
      inspection_report_no: null,
    };
    out.push({ flat, record: rec, qty, detail });
  }
  return out.sort((a, b) => a.flat.flat_number.localeCompare(b.flat.flat_number));
}

/* ------------------------------------------------------------------ */
/* Pending stage claims                                               */
/* ------------------------------------------------------------------ */

export interface PendingStageClaim {
  entry: BillingWorkEntry;
  item: BillingItem;
  stage: BillingStage;
  remaining: number;
  potential: number;
}

export function pendingStageClaims(args: {
  contractKey: string;
  entries: BillingWorkEntry[];
  claimLines: BillingClaimLine[];
  items: BillingItem[];
  stages: BillingStage[];
  openingStages: BillingOpeningStage[];
}): PendingStageClaim[] {
  const { contractKey, entries, claimLines, items, stages, openingStages } = args;
  const itemById = new Map(
    items.filter((i) => i.contract_key === contractKey && i.active !== false).map((i) => [i.id, i]),
  );
  const stagesByItem = new Map<string, BillingStage[]>();
  for (const st of stages.filter((s) => s.contract_key === contractKey && s.active !== false)) {
    const list = stagesByItem.get(st.item_id) ?? [];
    list.push(st);
    stagesByItem.set(st.item_id, list);
  }
  const used = new Map<string, number>();
  for (const c of claimLines.filter((x) => x.contract_key === contractKey)) {
    const k = `${c.entry_id}|${c.stage_id}`;
    used.set(k, (used.get(k) ?? 0) + num(c.qty));
  }
  const openingClaimedByStage = new Map(
    openingStages.filter((o) => o.contract_key === contractKey).map((o) => [o.stage_id, num(o.claimed_qty)]),
  );
  const out: PendingStageClaim[] = [];
  for (const entry of entries.filter((e) => e.contract_key === contractKey)) {
    const item = itemById.get(entry.item_id);
    if (!item) continue;
    const isBaseline = entry.source === "baseline";
    for (const stage of (stagesByItem.get(entry.item_id) ?? []).sort(
      (a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0),
    )) {
      const already =
        (used.get(`${entry.id}|${stage.id}`) ?? 0) +
        (isBaseline ? openingClaimedByStage.get(stage.id) ?? 0 : 0);
      const remaining = num(entry.qty) - already;
      if (remaining > 0.0001) {
        out.push({
          entry,
          item,
          stage,
          remaining,
          potential: remaining * num(stage.payable_rate),
        });
      }
    }
  }
  return out;
}
