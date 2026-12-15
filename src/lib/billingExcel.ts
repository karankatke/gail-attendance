import type {
  BillingBill,
  BillingClaimLine,
  BillingContract,
  BillingItem,
  BillingLocation,
  BillingSiteAlias,
  BillingStage,
  BillingWorkEntry,
  BillModel,
  FlatDetailRow,
  RequiredDoc,
} from "./billing";
import { docTypeLabel, inr, num, plainMoney, prettyDate, prettyPeriod } from "./billing";

type ExcelJSModule = typeof import("exceljs");

async function loadExcel(): Promise<ExcelJSModule> {
  const mod = (await import("exceljs")) as unknown as ExcelJSModule & {
    default?: ExcelJSModule;
  };
  return mod.default ?? mod;
}

const COLORS = {
  navy: "FF1F3864",
  blue: "FF2F5597",
  lightBlue: "FFD9E2F3",
  lightGray: "FFF2F2F2",
  midGray: "FFB4C6E7",
  border: "FFBFBFBF",
  amber: "FFFFF2CC",
  green: "FFE2EFDA",
  white: "FFFFFFFF",
};

function borderAll(cell: import("exceljs").Cell) {
  const side = { style: "thin" as const, color: { argb: COLORS.border } };
  cell.border = { top: side, left: side, bottom: side, right: side };
}

function styleRange(
  ws: import("exceljs").Worksheet,
  r1: number,
  c1: number,
  r2: number,
  c2: number,
  style: {
    bold?: boolean;
    fill?: string;
    color?: string;
    size?: number;
    align?: "left" | "center" | "right";
    wrap?: boolean;
    border?: boolean;
    numFmt?: string;
  },
) {
  for (let r = r1; r <= r2; r++) {
    for (let c = c1; c <= c2; c++) {
      const cell = ws.getCell(r, c);
      if (style.bold !== undefined) cell.font = { ...(cell.font ?? {}), bold: style.bold };
      if (style.color || style.size) {
        cell.font = {
          ...(cell.font ?? {}),
          ...(style.color ? { color: { argb: style.color } } : {}),
          ...(style.size ? { size: style.size } : {}),
        };
      }
      if (style.fill) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: style.fill } };
      }
      if (style.align) cell.alignment = { ...(cell.alignment ?? {}), horizontal: style.align, vertical: "middle", wrapText: style.wrap ?? true };
      if (style.border) borderAll(cell);
      if (style.numFmt) cell.numFmt = style.numFmt;
    }
  }
}

function setMoney(ws: import("exceljs").Worksheet, r: number, c: number, v: number) {
  const cell = ws.getCell(r, c);
  cell.value = v;
  cell.numFmt = "#,##0.00";
}

function mergeText(
  ws: import("exceljs").Worksheet,
  range: string,
  value: string | number,
  opts: { bold?: boolean; size?: number; fill?: string; color?: string; align?: "left" | "center" | "right"; border?: boolean; wrap?: boolean } = {},
) {
  ws.mergeCells(range);
  const first = range.split(":")[0];
  const cell = ws.getCell(first);
  cell.value = value;
  if (opts.bold !== undefined || opts.size || opts.color) {
    cell.font = {
      ...(cell.font ?? {}),
      ...(opts.bold !== undefined ? { bold: opts.bold } : {}),
      ...(opts.size ? { size: opts.size } : {}),
      ...(opts.color ? { color: { argb: opts.color } } : {}),
    };
  }
  cell.alignment = { horizontal: opts.align ?? "left", vertical: "middle", wrapText: opts.wrap ?? true };
  if (opts.fill) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: opts.fill } };
  if (opts.border) {
    const [a, b] = range.split(":");
    const wb = ws.workbook;
    const start = decodeCell(a);
    const end = decodeCell(b ?? a);
    for (let r = start.r; r <= end.r; r++) {
      for (let c = start.c; c <= end.c; c++) borderAll(ws.getCell(r, c));
    }
    void wb;
  }
}

function decodeCell(ref: string): { r: number; c: number } {
  const m = /^([A-Z]+)(\d+)$/.exec(ref);
  if (!m) return { r: 1, c: 1 };
  let c = 0;
  for (const ch of m[1]) c = c * 26 + (ch.charCodeAt(0) - 64);
  return { r: Number(m[2]), c };
}

function pctLabel(stage: BillingStage): string {
  return `${Math.round(num(stage.percent) * 1000) / 10}%`;
}

function sanitizeSheetName(name: string, used: Set<string>): string {
  let base = name.replace(/[\[\]:*?/\\]/g, " ").trim().slice(0, 28);
  if (!base) base = "Sheet";
  let out = base;
  let i = 2;
  while (used.has(out.toLowerCase())) {
    out = `${base.slice(0, 26)} ${i}`.slice(0, 31);
    i++;
  }
  used.add(out.toLowerCase());
  return out;
}

export interface BuildBillingWorkbookArgs {
  contract: BillingContract;
  bill: BillingBill;
  bills: BillingBill[];
  model: BillModel;
  allItems: BillingItem[];
  allStages: BillingStage[];
  entries: BillingWorkEntry[];
  claimLines: BillingClaimLine[];
  locations: BillingLocation[];
  siteAliases: BillingSiteAlias[];
  requiredDocs: RequiredDoc[];
  entriesMeta?: Record<string, unknown>;
}

export async function buildBillingWorkbook(args: BuildBillingWorkbookArgs): Promise<Blob> {
  const ExcelJS = await loadExcel();
  const { contract, bill, model, allItems, allStages, entries, claimLines, requiredDocs } = args;
  const { totals } = model;
  const isDraft = bill.status === "open" || bill.status === "ready";
  const wb = new ExcelJS.Workbook();
  wb.creator = "GAIL Attendance Register";
  wb.company = contract.contractor_name ?? "";
  wb.title = `${bill.ra_no} · ${contract.name}`;
  wb.created = new Date();
  wb.calcProperties.fullCalcOnLoad = true;

  const ckey = contract.key;
  const siteAliasMap = new Map(
    args.siteAliases.filter((a) => a.contract_key === ckey).map((a) => [a.location_id, a.alias]),
  );
  const locName = new Map(args.locations.map((l) => [l.id, l.name]));
  const itemById = new Map(allItems.filter((i) => i.contract_key === ckey).map((i) => [i.id, i]));
  const stageById = new Map(allStages.filter((s) => s.contract_key === ckey).map((s) => [s.id, s]));
  const entryById = new Map(entries.map((e) => [e.id, e]));
  const periodText = prettyPeriod(bill.period_start, bill.period_end);
  const submission = bill.submission_date ?? (bill.status === "finalised" || bill.status === "sent" ? new Date().toISOString().slice(0, 10) : "");
  const raBillLabel = `RA BILL - ${String(bill.ra_seq).padStart(2, "0")}${isDraft ? "  (DRAFT)" : ""}`;
  const invoiceNo = bill.gst_invoice_no ?? `${contract.gst_invoice_prefix ?? "GG/RA-"}${String(bill.ra_seq).padStart(2, "0")}`;
  const aopInvoice = `${contract.aop_invoice_prefix ?? "AK/GGL/RA-"}${String(bill.ra_seq).padStart(2, "0")}`;
  const prevIncomeTax = totals.prevIncomeTax;
  const prevLabourCess = totals.prevLabourCess;
  const prevGstTds = totals.prevGstTds;
  const cumIncomeTax = prevIncomeTax + totals.incomeTax;
  const cumLabourCess = prevLabourCess + totals.labourCess;
  const cumGstTds = prevGstTds + totals.gstTds;

  /* ---------------------------------------------------------------- */
  /* MOP                                                               */
  /* ---------------------------------------------------------------- */
  const mop = wb.addWorksheet("MOP", { properties: { defaultRowHeight: 18 } });
  mop.columns = [{ width: 7 }, { width: 38 }, { width: 19 }, { width: 19 }, { width: 19 }];
  mergeText(mop, "A2:E2", "MEMORANDUM OF PAYMENT", { bold: true, size: 14, align: "center" });
  mop.getCell("A3").value = raBillLabel;
  mop.getCell("A3").font = { bold: true, size: 11 };
  mop.getCell("C3").value = "Measurement Period:";
  mop.getCell("D3").value = periodText;
  mergeText(mop, "D3:E3", periodText);
  mop.getCell("C4").value = "Date of Submission:";
  mop.getCell("D4").value = submission ? prettyDate(submission) : "—";
  mergeText(mop, "D4:E4", submission ? prettyDate(submission) : "—");

  const infoRows: [string, string, string][] = [
    ["1", "Name of Work:", contract.project_name ?? ""],
    ["2", "Name of Contactor:", contract.contractor_name ?? ""],
    ["3", "PAN No:", contract.pan_no ?? ""],
    ["4", "FOA No. and Date:", contract.loa_text ?? ""],
  ];
  infoRows.forEach(([sl, label, val], idx) => {
    const r = 5 + idx;
    mop.getCell(r, 1).value = sl;
    mop.getCell(r, 2).value = label;
    mop.getCell(r, 2).font = { bold: true };
    mergeText(mop, `C${r}:E${r}`, val);
  });
  mop.getCell("A9").value = "5";
  mop.getCell("B9").value = "Contract Value:";
  mop.getCell("B9").font = { bold: true };
  mergeText(mop, "C9:E9", totals.contractValue);
  mop.getCell("C9").numFmt = "#,##0.00";
  mop.getCell("A10").value = "6";
  mop.getCell("B10").value = "Value of Work done:";
  mop.getCell("B10").font = { bold: true };
  mergeText(mop, "C10:E10", totals.taxable);
  mop.getCell("C10").numFmt = "#,##0.00";

  const mopHead = ["Sl.", "Description", "Upto Previous bill (Rs.)", "In This Bill (Rs.)", "Upto Date Bill (Rs.)"];
  mopHead.forEach((h, i) => {
    mop.getCell(11, i + 1).value = h;
  });
  styleRange(mop, 11, 1, 11, 5, { bold: true, fill: COLORS.navy, color: COLORS.white, align: "center", border: true });

  const mopRows: [number, string, number, number, number][] = [
    [12, "1. Value of Work done:", totals.prevTaxable, totals.taxable, totals.cumulativeTaxable],
    [13, "2. Value for Extra Work", 0, 0, 0],
    [14, "3. Value for AHR Work", 0, 0, 0],
    [15, "4. Total Value of Work Done", totals.prevTaxable, totals.taxable, totals.cumulativeTaxable],
    [16, "5. Taxable Value", totals.prevTaxable, totals.taxable, totals.cumulativeTaxable],
    [17, "6. IGST (18%)", totals.prevGst, totals.gst, totals.cumulativeGst],
    [18, "7. Total Amount (Sl.No.4+5+6)", totals.prevGross, totals.gross, totals.cumulativeGross],
    [19, "8. Deduction", 0, 0, 0],
    [20, "9. Gross Value of Work done (Sl.No.8-9)", totals.prevGross, totals.gross, totals.cumulativeGross],
    [21, "10. Income Tax @ 1% On (Sl. No. 4)", prevIncomeTax, totals.incomeTax, cumIncomeTax],
    [22, "11. Labour Cess @1% On (Sl. No.10)", prevLabourCess, totals.labourCess, cumLabourCess],
    [23, "12. GST TDS @ 2% on (Sl No. 4)", prevGstTds, totals.gstTds, cumGstTds],
    [24, "13. Total Recoveries (Sl.No.10+11+12+13)", totals.prevRecoveries, totals.recoveries, totals.cumulativeRecoveries],
    [25, "14. Net Payable (Sl.No.9-13)", totals.prevNet, totals.net, totals.cumulativeNet],
  ];
  for (const [r, label, a, b, c] of mopRows) {
    mop.getCell(r, 1).value = label.split(". ")[0].replace(".", "");
    mop.getCell(r, 2).value = label.replace(/^\d+\.\s*/, "");
    setMoney(mop, r, 3, a);
    setMoney(mop, r, 4, b);
    setMoney(mop, r, 5, c);
    styleRange(mop, r, 1, r, 5, { border: true });
    if (r === 15 || r === 18 || r === 25) {
      styleRange(mop, r, 1, r, 5, { bold: true, fill: r === 25 ? COLORS.lightBlue : COLORS.lightGray });
    }
  }
  mergeText(mop, "A26:E26", `Net Amount payable (in words): ${totals.amountInWords}`, { bold: true, fill: COLORS.amber, border: true });
  mop.getCell("A27").value = "Remarks : NILL";
  mop.getCell("A28").value = "CERTIFIED THAT :";
  mop.getCell("A28").font = { bold: true };
  const cert = [
    "This bill is not referred earlier.",
    "The work has been executed satisfactorily as per terms & condition of the contract and in accordance with drawings / specifications issued / approved for the construction.",
    "100% measurements have been checked.",
    "All the Inspection Reports including preceeding activities, qualifying the stage payments have been verified",
  ];
  cert.forEach((txt, i) => {
    const r = 29 + i;
    mop.getCell(r, 1).value = i + 1;
    mergeText(mop, `B${r}:E${r}`, txt);
  });
  mop.getCell("A33").value = "Remarks (if any):";
  mop.getCell("A34").value = (contract.contractor_name ?? "").replace(/^M\/s\.?\s*/i, "").toUpperCase();
  mop.getCell("C34").value = "For Resonance";
  mop.getCell("E34").value = "For GAIL Gas Limited";
  styleRange(mop, 34, 1, 34, 5, { bold: true, align: "center" });
  mop.getCell("A35").value = "Sign";
  mop.getCell("C35").value = "Sign";
  mop.getCell("E35").value = "Sign";
  mop.getCell("A36").value = "Date";
  mop.getCell("C36").value = "Date";
  mop.getCell("E36").value = "Date";
  mop.getCell("A37").value = "Name";
  mop.getCell("B37").value = contract.contractor_sign_name ?? "";
  mop.getCell("C37").value = "Name";
  mop.getCell("E37").value = "Name";
  mop.pageSetup = { orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
  mop.views = [{ state: "frozen", ySplit: 11 }];

  /* ---------------------------------------------------------------- */
  /* Print abstract (AOP_for Print / Sheet1)                           */
  /* ---------------------------------------------------------------- */
  const printName = contract.work_type === "PE" ? "Sheet1" : "AOP_for Print";
  const abs = wb.addWorksheet(printName, { properties: { defaultRowHeight: 18 } });
  abs.columns = [
    { width: 14 },
    { width: 55 },
    { width: 10 },
    { width: 8 },
    { width: 12 },
    { width: 10 },
    { width: 12 },
    { width: 14 },
    { width: 12 },
    { width: 12 },
    { width: 12 },
    { width: 14 },
    { width: 14 },
    { width: 14 },
  ];
  mergeText(abs, "A2:B2", "Project:", { bold: true });
  mergeText(abs, "C2:N2", contract.project_name ?? "");
  mergeText(abs, "A3:B3", "Client:", { bold: true });
  mergeText(abs, "C3:N3", contract.client_name ?? "GAIL Gas Limited");
  mergeText(abs, "A4:B4", "Consultant:", { bold: true });
  mergeText(abs, "C4:H4", contract.consultant_name ?? "M/s Resonance Energy Pvt Ltd");
  mergeText(abs, "I4:N4", `INVOICE NO:- ${aopInvoice}`, { bold: true });
  mergeText(abs, "A5:B5", "Contractor", { bold: true });
  mergeText(abs, "C5:H5", contract.contractor_name ?? "");
  mergeText(abs, "I5:N5", "MEASUREMENT PERIOD", { bold: true });
  mergeText(abs, "A6:B6", "FOA", { bold: true });
  mergeText(abs, "C6:H6", contract.loa_text ?? "");
  mergeText(abs, "I6:N6", periodText);

  const absHead = ["SOR No.", "Item Description", "Qty", "UOM", "Unit Rate", "% of payment", "Payable Rate", "Total Amount"];
  absHead.forEach((h, i) => (abs.getCell(7, i + 1).value = h));
  styleRange(abs, 7, 1, 7, 8, { bold: true, fill: COLORS.navy, color: COLORS.white, align: "center", border: true });
  ["I", "J", "K", "L", "M", "N"].forEach((_, i) => (abs.getCell(8, 9 + i).value = ["Up to previous", "In this bill", "Cumulative", "Up to previous", "In this bill", "Cumulative"][i]));
  mergeText(abs, "I7:K7", "Abstract of Quantity", { bold: true, fill: COLORS.blue, color: COLORS.white, align: "center", border: true });
  mergeText(abs, "L7:N7", "Abstract of Payment", { bold: true, fill: COLORS.blue, color: COLORS.white, align: "center", border: true });
  styleRange(abs, 8, 9, 8, 14, { bold: true, fill: COLORS.lightBlue, align: "center", border: true });

  let ar = 9;
  const absItems = model.items.filter((m) => m.C > 0.000001 || m.M > 0.000001 || m.J > 0.000001 || m.N > 0.000001);
  for (const m of absItems) {
    abs.getCell(ar, 1).value = m.item.code;
    abs.getCell(ar, 2).value = m.item.title;
    styleRange(abs, ar, 1, ar, 14, { bold: true, fill: COLORS.lightGray, border: true, wrap: true });
    ar++;
    for (const row of m.rows) {
      const st = row.stage;
      abs.getCell(ar, 1).value = st.code;
      abs.getCell(ar, 2).value = st.description ?? "";
      const cQty = abs.getCell(ar, 3);
      cQty.value = row.C;
      cQty.numFmt = "#,##0.000";
      abs.getCell(ar, 4).value = st.uom ?? m.item.uom ?? "";
      const er = abs.getCell(ar, 5);
      er.value = num(st.base_rate);
      er.numFmt = "#,##0.00";
      const fr = abs.getCell(ar, 6);
      fr.value = num(st.percent);
      fr.numFmt = "0%";
      const gr = abs.getCell(ar, 7);
      gr.value = num(st.payable_rate);
      gr.numFmt = "#,##0.00";
      setMoney(abs, ar, 8, row.H);
      const iq = abs.getCell(ar, 9);
      iq.value = row.I;
      iq.numFmt = "#,##0.000";
      const jq = abs.getCell(ar, 10);
      jq.value = row.J;
      jq.numFmt = "#,##0.000";
      const kq = abs.getCell(ar, 11);
      kq.value = row.K;
      kq.numFmt = "#,##0.000";
      setMoney(abs, ar, 12, row.L);
      setMoney(abs, ar, 13, row.M);
      setMoney(abs, ar, 14, row.N);
      styleRange(abs, ar, 1, ar, 14, { border: true, wrap: true });
      ar++;
    }
  }
  abs.getCell(ar, 1).value = "Total Contract Value";
  styleRange(abs, ar, 1, ar, 14, { bold: true, fill: COLORS.lightBlue, border: true });
  setMoney(abs, ar, 8, totals.contractValue);
  setMoney(abs, ar, 12, totals.prevTaxable);
  setMoney(abs, ar, 13, totals.taxable);
  setMoney(abs, ar, 14, totals.cumulativeTaxable);
  abs.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
  abs.views = [{ state: "frozen", ySplit: 8 }];

  /* ---------------------------------------------------------------- */
  /* Full AOP                                                          */
  /* ---------------------------------------------------------------- */
  const aop = wb.addWorksheet("AOP", { properties: { defaultRowHeight: 17 } });
  aop.columns = abs.columns;
  mergeText(aop, "A2:B2", "Project:", { bold: true });
  mergeText(aop, "C2:N2", contract.project_name ?? "");
  mergeText(aop, "A3:B3", "Client:", { bold: true });
  mergeText(aop, "C3:N3", contract.client_name ?? "GAIL Gas Limited");
  mergeText(aop, "A4:B4", "Consultant:", { bold: true });
  mergeText(aop, "C4:H4", contract.consultant_name ?? "M/s Resonance Energy Pvt Ltd");
  mergeText(aop, "I4:N4", `INVOICE NO:- ${aopInvoice}`, { bold: true });
  mergeText(aop, "A5:B5", "Contractor", { bold: true });
  mergeText(aop, "C5:H5", contract.contractor_name ?? "");
  mergeText(aop, "I5:N5", "MEASUREMENT PERIOD", { bold: true });
  mergeText(aop, "A6:B6", "FOA", { bold: true });
  mergeText(aop, "C6:H6", contract.loa_text ?? "");
  mergeText(aop, "I6:N6", periodText);
  const aopHead = ["SOR No.", "Item Description", "Qty", "UOM", "Unit Rate", "% of payment", "Payable Rate", "Total Amount"];
  aopHead.forEach((h, i) => (aop.getCell(7, i + 1).value = h));
  styleRange(aop, 7, 1, 7, 8, { bold: true, fill: COLORS.navy, color: COLORS.white, align: "center", border: true });
  ["Up to previous", "In this bill", "Cumulative", "Up to previous", "In this bill", "Cumulative"].forEach(
    (h, i) => (aop.getCell(8, 9 + i).value = h),
  );
  mergeText(aop, "I7:K7", "Abstract of Quantity", { bold: true, fill: COLORS.blue, color: COLORS.white, align: "center", border: true });
  mergeText(aop, "L7:N7", "Abstract of Payment", { bold: true, fill: COLORS.blue, color: COLORS.white, align: "center", border: true });
  styleRange(aop, 8, 9, 8, 14, { bold: true, fill: COLORS.lightBlue, align: "center", border: true });

  let arow = 9;
  const staticItems = allItems
    .filter((i) => i.contract_key === ckey && i.active)
    .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  for (const item of staticItems) {
    const stRows = allStages
      .filter((s) => s.item_id === item.id)
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    aop.getCell(arow, 1).value = item.code;
    aop.getCell(arow, 2).value = item.title;
    styleRange(aop, arow, 1, arow, 14, { bold: true, fill: COLORS.lightBlue, border: true, wrap: true });
    arow++;
    for (const st of stRows) {
      const row = model.rows.find((r) => r.stage.id === st.id);
      aop.getCell(arow, 1).value = st.code;
      aop.getCell(arow, 2).value = st.description ?? "";
      const cQ = aop.getCell(arow, 3);
      cQ.value = row?.C ?? 0;
      cQ.numFmt = "#,##0.000";
      aop.getCell(arow, 4).value = st.uom ?? item.uom ?? "";
      const eC = aop.getCell(arow, 5);
      eC.value = num(st.base_rate);
      eC.numFmt = "#,##0.00";
      const fC = aop.getCell(arow, 6);
      fC.value = num(st.percent);
      fC.numFmt = "0%";
      const gC = aop.getCell(arow, 7);
      gC.value = num(st.payable_rate);
      gC.numFmt = "#,##0.00";
      setMoney(aop, arow, 8, row?.H ?? 0);
      const iC = aop.getCell(arow, 9);
      iC.value = row?.I ?? 0;
      iC.numFmt = "#,##0.000";
      const jC = aop.getCell(arow, 10);
      jC.value = row?.J ?? 0;
      jC.numFmt = "#,##0.000";
      const kC = aop.getCell(arow, 11);
      kC.value = row?.K ?? 0;
      kC.numFmt = "#,##0.000";
      setMoney(aop, arow, 12, row?.L ?? 0);
      setMoney(aop, arow, 13, row?.M ?? 0);
      setMoney(aop, arow, 14, row?.N ?? 0);
      styleRange(aop, arow, 1, arow, 14, { border: true, wrap: true, fill: row && row.M !== 0 ? COLORS.green : undefined });
      arow++;
    }
  }
  aop.getCell(arow, 1).value = "Total Contract Value";
  styleRange(aop, arow, 1, arow, 14, { bold: true, fill: COLORS.lightBlue, border: true });
  setMoney(aop, arow, 8, totals.contractValue);
  setMoney(aop, arow, 12, totals.prevTaxable);
  setMoney(aop, arow, 13, totals.taxable);
  setMoney(aop, arow, 14, totals.cumulativeTaxable);
  aop.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };
  aop.views = [{ state: "frozen", ySplit: 8 }];

  /* ---------------------------------------------------------------- */
  /* GST Invoice                                                       */
  /* ---------------------------------------------------------------- */
  const gst = wb.addWorksheet("GST Invoice", { properties: { defaultRowHeight: 18 } });
  gst.columns = [{ width: 6 }, { width: 44 }, { width: 12 }, { width: 12 }, { width: 12 }, { width: 18 }];
  mergeText(gst, "A1:F1", "GST INVOICE", { bold: true, size: 14, align: "center" });
  const gstInfo: [string, string, boolean][] = [
    ["NAME OF THE PROJECT", contract.project_name ?? "", false],
    ["FOA/WO NO.", contract.loa_text ?? "", false],
    ["PAN NO.", contract.pan_no ?? "", false],
    ["GSTIN", contract.gstin ?? "", false],
    ["PLACE OF REG.", contract.place_of_supply ?? "", false],
    ["PLACE FROM WHERE SERVICE/SUPPLY PROVIDED", contract.place_from ?? "", false],
    ["GGL/GSTIN", contract.ggl_gstin ?? "", false],
    ["PLACE OF REG.", contract.place_of_supply ?? "", false],
    ["SAC/HSN CODE", contract.sac_code ?? "", false],
    ["PLACE OF WORK", "BENGALURU, KARNATAKA", false],
    ["INVOICE NO", invoiceNo, true],
    ["INVOICE DATE", submission ? prettyDate(submission) : "—", false],
    ["INVOICE TO", "Project Manager", false],
  ];
  gstInfo.forEach(([label, value], idx) => {
    const r = 2 + idx;
    gst.getCell(r, 1).value = label;
    gst.getCell(r, 1).font = { bold: true, size: 9 };
    mergeText(gst, `B${r}:F${r}`, value, { size: 9 });
  });
  gst.getCell(15, 1).value = "GAIL GAS LIMITED,S-44.3rd floor,M.S. Complex";
  mergeText(gst, "B15:F15", "GAIL GAS LIMITED,S-44.3rd floor,M.S. Complex");
  gst.getCell(16, 1).value = "New BEL Road";
  mergeText(gst, "B16:F16", "New BEL Road");
  gst.getCell(17, 1).value = "Bengaluru-560054.";
  mergeText(gst, "B17:F17", "Bengaluru-560054.");
  const gstHead = ["SL. No.", "DESCRIPTION", "", "", "", "AMOUNT PAYABLE   ( Rs. )"];
  gstHead.forEach((h, i) => (gst.getCell(18, i + 1).value = h));
  styleRange(gst, 18, 1, 18, 6, { bold: true, fill: COLORS.navy, color: COLORS.white, align: "center", border: true });
  gst.getCell(19, 1).value = "A";
  mergeText(gst, "B19:E19", contract.project_name ?? "");
  setMoney(gst, 19, 6, totals.taxable);
  gst.getCell(20, 1).value = "B";
  mergeText(gst, "B20:E20", `CGST @ ${num(contract.cgst_rate)}%`);
  setMoney(gst, 20, 6, (totals.taxable * num(contract.cgst_rate)) / 100);
  gst.getCell(21, 1).value = "C";
  mergeText(gst, "B21:E21", `SGST @ ${num(contract.sgst_rate)}%`);
  setMoney(gst, 21, 6, (totals.taxable * num(contract.sgst_rate)) / 100);
  gst.getCell(22, 1).value = "D";
  mergeText(gst, "B22:E22", "AMOUNT OF TAX CHARGED");
  setMoney(gst, 22, 6, totals.gst);
  gst.getCell(23, 1).value = "E";
  mergeText(gst, "B23:E23", "Total ( A+D)");
  setMoney(gst, 23, 6, totals.gross);
  gst.getCell(24, 1).value = "Net  Amount";
  mergeText(gst, "B24:E24", "");
  setMoney(gst, 24, 6, totals.gross);
  gst.getCell(25, 1).value = "Net Amount in Words : ";
  mergeText(gst, "B25:F25", totals.amountInWords, { bold: true });
  gst.getCell(26, 1).value = `For ${(contract.contractor_name ?? "").replace(/^M\/s\.?\s*/i, "")}`;
  styleRange(gst, 26, 1, 26, 6, { bold: true });
  gst.getCell(27, 1).value = "AUTHORISED SIGNATORY (with stamp and date)";
  styleRange(gst, 19, 1, 25, 6, { border: true });
  gst.pageSetup = { orientation: "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 };

  /* ---------------------------------------------------------------- */
  /* Claims register                                                   */
  /* ---------------------------------------------------------------- */
  const claims = wb.addWorksheet("Claims", { properties: { defaultRowHeight: 18 } });
  claims.columns = [{ width: 18 }, { width: 12 }, { width: 40 }, { width: 24 }, { width: 10 }, { width: 10 }, { width: 10 }, { width: 12 }, { width: 14 }];
  mergeText(claims, "A1:I1", `${bill.ra_no} · Claims register${isDraft ? " (DRAFT)" : ""}`, { bold: true, size: 13, fill: COLORS.navy, color: COLORS.white });
  const claimHead = ["Site", "Item", "Item Description", "Stage", "%", "Date", "Qty", "Rate", "Amount"];
  claimHead.forEach((h, i) => (claims.getCell(3, i + 1).value = h));
  styleRange(claims, 3, 1, 3, 9, { bold: true, fill: COLORS.lightBlue, border: true, align: "center" });
  let cr = 4;
  const billClaims = claimLines.filter((c) => c.bill_id === bill.id);
  for (const c of billClaims) {
    const e = entryById.get(c.entry_id);
    const item = itemById.get(c.item_id);
    const st = stageById.get(c.stage_id);
    const site = c.location_id ? siteAliasMap.get(c.location_id) ?? locName.get(c.location_id) ?? "Site" : "—";
    claims.getCell(cr, 1).value = site;
    claims.getCell(cr, 2).value = item?.code ?? "";
    claims.getCell(cr, 3).value = item?.title ?? "";
    claims.getCell(cr, 4).value = `${st ? pctLabel(st) : ""} — ${st?.description ?? ""}`;
    const pc = claims.getCell(cr, 5);
    pc.value = num(st?.percent);
    pc.numFmt = "0%";
    claims.getCell(cr, 6).value = prettyDate(c.work_date ?? e?.work_date ?? "");
    const qc = claims.getCell(cr, 7);
    qc.value = num(c.qty);
    qc.numFmt = "#,##0.000";
    const rc = claims.getCell(cr, 8);
    rc.value = num(c.rate);
    rc.numFmt = "#,##0.00";
    setMoney(claims, cr, 9, num(c.amount));
    styleRange(claims, cr, 1, cr, 9, { border: true, wrap: true });
    cr++;
  }
  claims.getCell(cr, 8).value = "Total";
  setMoney(claims, cr, 9, totals.taxable);
  styleRange(claims, cr, 1, cr, 9, { bold: true, fill: COLORS.lightGray, border: true });
  claims.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1 };

  /* ---------------------------------------------------------------- */
  /* Document index                                                    */
  /* ---------------------------------------------------------------- */
  const docSheet = wb.addWorksheet("Documents", { properties: { defaultRowHeight: 18 } });
  docSheet.columns = [{ width: 8 }, { width: 34 }, { width: 24 }, { width: 14 }, { width: 26 }, { width: 26 }, { width: 14 }];
  mergeText(docSheet, "A1:G1", `${bill.ra_no} · Required supporting documents${isDraft ? " (DRAFT)" : ""}`, { bold: true, size: 13, fill: COLORS.navy, color: COLORS.white });
  const dHead = ["#", "Document", "Site", "Item", "Flat / Entry", "Status", "File"];
  dHead.forEach((h, i) => (docSheet.getCell(3, i + 1).value = h));
  styleRange(docSheet, 3, 1, 3, 7, { bold: true, fill: COLORS.lightBlue, border: true, align: "center" });
  if (requiredDocs.length === 0) {
    mergeText(docSheet, "A4:G4", "No documents required for the claimed items in this bill.", { border: true });
  } else {
    requiredDocs.forEach((d, idx) => {
      const r = 4 + idx;
      docSheet.getCell(r, 1).value = idx + 1;
      docSheet.getCell(r, 2).value = d.label || docTypeLabel(d.doc_type);
      docSheet.getCell(r, 3).value = d.site_name;
      docSheet.getCell(r, 4).value = d.item_code;
      docSheet.getCell(r, 5).value = d.flat_label ?? "Entry";
      docSheet.getCell(r, 6).value = d.satisfied
        ? d.source === "app_form"
          ? "Linked from app GAIL form"
          : "Attached"
        : "MISSING";
      docSheet.getCell(r, 7).value = d.doc?.file_name ?? (d.source === "app_form" ? "Form scan in app" : "");
      styleRange(docSheet, r, 1, r, 7, {
        border: true,
        wrap: true,
        fill: d.satisfied ? undefined : COLORS.amber,
      });
    });
    const tr = 4 + requiredDocs.length;
    const attached = requiredDocs.filter((d) => d.satisfied).length;
    docSheet.getCell(tr + 1, 2).value = `Attached ${attached} of ${requiredDocs.length} required documents`;
    styleRange(docSheet, tr + 1, 1, tr + 1, 7, { bold: true });
  }

  /* ---------------------------------------------------------------- */
  /* Measurement sheets for claimed items                              */
  /* ---------------------------------------------------------------- */
  const usedNames = new Set(wb.worksheets.map((w) => w.name.toLowerCase()));
  const claimedItemIds = [...new Set(billClaims.map((c) => c.item_id))];
  for (const itemId of claimedItemIds) {
    const item = itemById.get(itemId);
    if (!item) continue;
    const itemClaims = billClaims.filter((c) => c.item_id === itemId);
    const entryIds = [...new Set(itemClaims.map((c) => c.entry_id))];
    const itemEntries = entryIds.map((id) => entryById.get(id)).filter(Boolean) as BillingWorkEntry[];
    if (itemEntries.length === 0) continue;
    const flatRows: { row: FlatDetailRow; entry: BillingWorkEntry }[] = [];
    const manualRows: BillingWorkEntry[] = [];
    for (const e of itemEntries) {
      const rows = e.details?.rows ?? [];
      if (rows.length > 0) {
        for (const row of rows) flatRows.push({ row, entry: e });
      } else {
        manualRows.push(e);
      }
    }
    const sheet = wb.addWorksheet(sanitizeSheetName(`MS ${item.code}`, usedNames), {
      properties: { defaultRowHeight: 18 },
    });
    const flatMode = flatRows.length > 0;
    sheet.columns = flatMode
      ? [
          { width: 6 },
          { width: 26 },
          { width: 26 },
          { width: 12 },
          { width: 13 },
          { width: 12 },
          { width: 15 },
          { width: 16 },
          { width: 14 },
          { width: 9 },
          { width: 18 },
        ]
      : [{ width: 6 }, { width: 30 }, { width: 26 }, { width: 13 }, { width: 12 }, { width: 9 }, { width: 28 }];

    mergeText(sheet, flatMode ? "A1:K1" : "A1:G1", "MEASUREMENT SHEET", { bold: true, size: 14, align: "center" });
    mergeText(sheet, flatMode ? "A2:K2" : "A2:G2", `SOR ITEM NO: ${item.code}`, { bold: true, align: "center" });
    mergeText(sheet, flatMode ? "A3:K3" : "A3:G3", item.title, { bold: true, align: "center", wrap: true });
    mergeText(sheet, flatMode ? "A4:K4" : "A4:G4", contract.project_name ?? "");
    mergeText(sheet, flatMode ? "A5:K5" : "A5:G5", `CLIENT: ${contract.client_name ?? "GAIL Gas Limited"}   |   ${bill.ra_no}   |   ${periodText}`);
    mergeText(sheet, flatMode ? "A6:K6" : "A6:G6", `CONSULTANT: ${contract.consultant_name ?? "M/s Resonance Energy Pvt Ltd"}   |   CONTRACTOR: ${contract.contractor_name ?? ""}`);
    mergeText(sheet, flatMode ? "A7:K7" : "A7:G7", contract.loa_text ?? "");
    const headerRow = 9;
    if (flatMode) {
      const h = [
        "S. No.",
        "Address",
        "Inspection report No.",
        "House No.",
        "Date",
        item.flat_source === "gi_length" || item.flat_source === "mlc_length" ? "Length (m)" : "Qty",
        "BP No.",
        "Meter No.",
        "Meter Make",
        "LHS/RHS",
        "Remark",
      ];
      h.forEach((x, i) => (sheet.getCell(headerRow, i + 1).value = x));
      styleRange(sheet, headerRow, 1, headerRow, 11, { bold: true, fill: COLORS.lightBlue, border: true, align: "center", wrap: true });
      let sr = headerRow + 1;
      let total = 0;
      flatRows.forEach(({ row, entry }, idx) => {
        sheet.getCell(sr, 1).value = idx + 1;
        sheet.getCell(sr, 2).value = row.address ?? siteAliasMap.get(entry.location_id ?? "") ?? locName.get(entry.location_id ?? "") ?? "";
        sheet.getCell(sr, 3).value = row.inspection_report_no ?? entry.inspection_report_no ?? "";
        sheet.getCell(sr, 4).value = row.house_no;
        sheet.getCell(sr, 5).value = prettyDate(row.date ?? entry.work_date);
        const q = sheet.getCell(sr, 6);
        q.value = num(row.qty);
        q.numFmt = "#,##0.000";
        total += num(row.qty);
        sheet.getCell(sr, 7).value = row.bp_no ?? "";
        sheet.getCell(sr, 8).value = row.meter_no ?? "";
        sheet.getCell(sr, 9).value = row.meter_make ?? "";
        sheet.getCell(sr, 10).value = row.meter_side ?? "";
        sheet.getCell(sr, 11).value = entry.remarks ?? "";
        styleRange(sheet, sr, 1, sr, 11, { border: true, wrap: true });
        sr++;
      });
      sheet.getCell(sr, 4).value = "Total";
      const tQ = sheet.getCell(sr, 6);
      tQ.value = total;
      tQ.numFmt = "#,##0.000";
      styleRange(sheet, sr, 1, sr, 11, { bold: true, fill: COLORS.lightGray, border: true });
      mergeText(sheet, `A${sr + 2}:K${sr + 2}`, "Certified that the work is done as per drawings, specifications and approved deviations.");
      sheet.getCell(sr + 4, 1).value = "Contractor";
      sheet.getCell(sr + 4, 5).value = "Consultant";
      sheet.getCell(sr + 4, 9).value = "For GAIL Gas Limited";
      styleRange(sheet, sr + 4, 1, sr + 4, 11, { bold: true });
      sheet.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1 };
    } else {
      const h = ["S. No.", "Address", "Inspection Report No.", "Date", "Quantity", "UOM", "Remarks"];
      h.forEach((x, i) => (sheet.getCell(headerRow, i + 1).value = x));
      styleRange(sheet, headerRow, 1, headerRow, 7, { bold: true, fill: COLORS.lightBlue, border: true, align: "center", wrap: true });
      let sr = headerRow + 1;
      let total = 0;
      manualRows.forEach((e, idx) => {
        sheet.getCell(sr, 1).value = idx + 1;
        sheet.getCell(sr, 2).value = siteAliasMap.get(e.location_id ?? "") ?? locName.get(e.location_id ?? "") ?? "";
        sheet.getCell(sr, 3).value = e.inspection_report_no ?? "";
        sheet.getCell(sr, 4).value = prettyDate(e.work_date);
        const q = sheet.getCell(sr, 5);
        q.value = num(e.qty);
        q.numFmt = "#,##0.000";
        total += num(e.qty);
        sheet.getCell(sr, 6).value = e.uom ?? item.uom ?? "";
        sheet.getCell(sr, 7).value = e.remarks ?? "";
        styleRange(sheet, sr, 1, sr, 7, { border: true, wrap: true });
        sr++;
      });
      sheet.getCell(sr, 4).value = "Total";
      const tQ = sheet.getCell(sr, 5);
      tQ.value = total;
      tQ.numFmt = "#,##0.000";
      styleRange(sheet, sr, 1, sr, 7, { bold: true, fill: COLORS.lightGray, border: true });
      mergeText(sheet, `A${sr + 2}:G${sr + 2}`, "Certified that the work is done as per drawings, specifications and approved deviations.");
      sheet.getCell(sr + 4, 1).value = "Contractor";
      sheet.getCell(sr + 4, 4).value = "Consultant";
      sheet.getCell(sr + 4, 7).value = "For GAIL Gas Limited";
      styleRange(sheet, sr + 4, 1, sr + 4, 7, { bold: true });
      sheet.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1 };
    }
  }

  const buffer = await wb.xlsx.writeBuffer();
  return new Blob([buffer], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
}

export function billingWorkbookName(contract: BillingContract, bill: BillingBill): string {
  const tag = bill.status === "open" || bill.status === "ready" ? "DRAFT" : "FINAL";
  return `${bill.ra_no}_${contract.work_type}_${tag}_${new Date().toISOString().slice(0, 10)}.xlsx`;
}

/** Short text summary used by tests / tips. */
export function moneySummary(v: number): string {
  return `${inr(v)} (${plainMoney(v)})`;
}
