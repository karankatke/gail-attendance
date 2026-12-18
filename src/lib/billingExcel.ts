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
  BillTotals,
  FlatDetailRow,
  RequiredDoc,
} from "./billing";
import { docTypeLabel, num, prettyDate } from "./billing";
import { trackerKey, type SahajFlatRow, type SahajTrackerRow } from "./sahajFlats";

type ExcelJSModule = typeof import("exceljs");
type Workbook = import("exceljs").Workbook;
type Worksheet = import("exceljs").Worksheet;
type Cell = import("exceljs").Cell;

async function loadExcel(): Promise<ExcelJSModule> {
  const mod = (await import("exceljs")) as unknown as ExcelJSModule & {
    default?: ExcelJSModule;
  };
  return mod.default ?? mod;
}

const COLORS = {
  border: "FF808080",
  lightGray: "FFF2F2F2",
  lightBlue: "FFD9E2F3",
  navy: "FF1F3864",
  white: "FFFFFFFF",
};

function borderAll(cell: Cell) {
  const side = { style: "thin" as const, color: { argb: COLORS.border } };
  cell.border = { top: side, left: side, bottom: side, right: side };
}

function styleRange(
  ws: Worksheet,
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
      if (style.align)
        cell.alignment = {
          ...(cell.alignment ?? {}),
          horizontal: style.align,
          vertical: "middle",
          wrapText: style.wrap ?? true,
        };
      if (style.border) borderAll(cell);
      if (style.numFmt) cell.numFmt = style.numFmt;
    }
  }
}

function setMoney(ws: Worksheet, r: number, c: number, v: number) {
  const cell = ws.getCell(r, c);
  cell.value = v;
  cell.numFmt = "#,##0.00";
}

function mergeText(
  ws: Worksheet,
  range: string,
  value: string | number,
  opts: {
    bold?: boolean;
    size?: number;
    fill?: string;
    color?: string;
    align?: "left" | "center" | "right";
    border?: boolean;
    wrap?: boolean;
  } = {},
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
  cell.alignment = {
    horizontal: opts.align ?? "left",
    vertical: "middle",
    wrapText: opts.wrap ?? true,
  };
  if (opts.fill)
    cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: opts.fill } };
  if (opts.border) {
    const [a, b] = range.split(":");
    const start = decodeCell(a);
    const end = decodeCell(b ?? a);
    for (let r = start.r; r <= end.r; r++) {
      for (let c = start.c; c <= end.c; c++) borderAll(ws.getCell(r, c));
    }
  }
}

function decodeCell(ref: string): { r: number; c: number } {
  const m = /^([A-Z]+)(\d+)$/.exec(ref.replace(/\$/g, ""));
  if (!m) return { r: 1, c: 1 };
  let c = 0;
  for (const ch of m[1]) c = c * 26 + (ch.charCodeAt(0) - 64);
  return { r: Number(m[2]), c };
}

function decodeRange(range: string): { r1: number; c1: number; r2: number; c2: number } {
  const [a, b] = range.split(":");
  const s = decodeCell(a);
  const e = decodeCell(b ?? a);
  return { r1: s.r, c1: s.c, r2: e.r, c2: e.c };
}

function encodeCell(r: number, c: number): string {
  let s = "";
  let n = c;
  while (n > 0) {
    const rem = (n - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    n = Math.floor((n - 1) / 26);
  }
  return `${s}${r}`;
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

function templatePeriodText(start: string, end: string): string {
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const fmt = (iso: string) => {
    const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
    if (!y || !m || !d) return iso;
    return `${String(d).padStart(2, "0")}-${MONTHS[m - 1] ?? ""}`;
  };
  return `${fmt(start)} to ${fmt(end)}`;
}

function utcDate(iso: string | null | undefined): Date {
  if (iso) {
    const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
    if (y && m && d) return new Date(Date.UTC(y, m - 1, d));
  }
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

function clearCell(ws: Worksheet, r: number, c: number) {
  const cell = ws.getCell(r, c);
  cell.value = null;
  cell.style = {};
}

interface TemplateImage {
  id: number;
  col: number;
  width: number;
  height: number;
}

function logosFromMop(mop: Worksheet): TemplateImage[] {
  return mop
    .getImages()
    .map((img: any) => ({
      id: img.imageId as number,
      col: (img.range?.tl?.nativeCol ?? 0) as number,
      width: Math.max(40, Math.round(img.range?.ext?.width ?? 140)),
      height: Math.max(30, Math.round(img.range?.ext?.height ?? 70)),
    }))
    .sort((a, b) => a.col - b.col);
}

async function loadTemplateWorkbook(contract: BillingContract): Promise<Workbook> {
  const ExcelJS = await loadExcel();
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/";
  const url = `${base}billing/RA-01_${contract.work_type}_printed.xlsx`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Template workbook not found: ${url}`);
  const data = await res.arrayBuffer();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data as never);
  wb.calcProperties.fullCalcOnLoad = true;
  return wb;
}

function updateMop(args: {
  mop: Worksheet;
  contract: BillingContract;
  bill: BillingBill;
  totals: BillTotals;
  isDraft: boolean;
  submission: string;
}) {
  const { mop, bill, totals, isDraft, submission } = args;
  const raLabel = `RA BILL - ${String(bill.ra_seq).padStart(2, "0")}${isDraft ? " (DRAFT)" : ""}`;
  mop.getCell("A3").value = raLabel;
  mop.getCell("D3").value = templatePeriodText(bill.period_start, bill.period_end);
  mop.getCell("D4").value = utcDate(submission);
  mop.getCell("C9").value = totals.contractValue;
  mop.getCell("C10").value = totals.taxable;

  const rows: [number, number, number, number][] = [
    [12, totals.prevTaxable, totals.taxable, totals.cumulativeTaxable],
    [13, 0, 0, 0],
    [14, 0, 0, 0],
    [15, totals.prevTaxable, totals.taxable, totals.cumulativeTaxable],
    [16, totals.prevTaxable, totals.taxable, totals.cumulativeTaxable],
    [17, totals.prevGst, totals.gst, totals.cumulativeGst],
    [18, totals.prevGross, totals.gross, totals.cumulativeGross],
    [19, 0, 0, 0],
    [20, totals.prevGross, totals.gross, totals.cumulativeGross],
    [21, totals.prevIncomeTax, totals.incomeTax, totals.prevIncomeTax + totals.incomeTax],
    [22, totals.prevLabourCess, totals.labourCess, totals.prevLabourCess + totals.labourCess],
    [23, totals.prevGstTds, totals.gstTds, totals.prevGstTds + totals.gstTds],
    [24, totals.prevRecoveries, totals.recoveries, totals.cumulativeRecoveries],
    [25, totals.prevNet, totals.net, totals.cumulativeNet],
  ];
  for (const [r, cVal, dVal, eVal] of rows) {
    mop.getCell(r, 3).value = cVal;
    mop.getCell(r, 4).value = dVal;
    mop.getCell(r, 5).value = eVal;
  }
  mop.getCell("A26").value = `Net Amount payable (in words): ${totals.amountInWords}`;
}

function updateGstInvoice(args: {
  gst: Worksheet;
  contract: BillingContract;
  bill: BillingBill;
  totals: BillTotals;
  submission: string;
  invoiceNo: string;
}) {
  const { gst, contract, totals, submission, invoiceNo } = args;
  gst.getCell("B2").value = contract.project_name ?? "";
  gst.getCell("B12").value = invoiceNo;
  gst.getCell("B13").value = utcDate(submission);
  gst.getCell("B19").value = contract.project_name ?? "";
  gst.getCell("B20").value = `CGST @ ${num(contract.cgst_rate)}%`;
  gst.getCell("B21").value = `SGST @ ${num(contract.sgst_rate)}%`;
  gst.getCell("F19").value = totals.taxable;
  gst.getCell("F20").value = (totals.taxable * num(contract.cgst_rate)) / 100;
  gst.getCell("F21").value = (totals.taxable * num(contract.sgst_rate)) / 100;
  gst.getCell("F22").value = totals.gst;
  gst.getCell("F23").value = totals.gross;
  gst.getCell("F24").value = totals.gross;
  gst.getCell("B25").value = totals.amountInWords;
  gst.getCell("A26").value = `For ${(contract.contractor_name ?? "").replace(/^M\/s\.?\s*/i, "")}`;
}

function updateAop(args: {
  aop: Worksheet;
  model: BillModel;
  allItems: BillingItem[];
  allStages: BillingStage[];
  totals: BillTotals;
  aopInvoice: string;
  bill: BillingBill;
}) {
  const { aop, model, allItems, allStages, totals, aopInvoice, bill } = args;
  const RNAME = (v: unknown) =>
    String(v ?? "")
      .replace(/\s+/g, "")
      .toLowerCase();
  aop.getCell("I4").value = `INVOICE NO:- ${aopInvoice}`;
  aop.getCell("I6").value = templatePeriodText(bill.period_start, bill.period_end);

  const contractItems = allItems.filter((i) => i.contract_key === model.contract.key);
  const itemByNorm = new Map(contractItems.map((i) => [RNAME(i.code), i]));
  const stageByNorm = new Map(
    allStages
      .filter((s) => s.contract_key === model.contract.key)
      .map((s) => [RNAME(s.code), s]),
  );
  const modelRowByStage = new Map(model.rows.map((r) => [r.stage.id, r]));

  let totalRow = 0;
  for (let r = 9; r <= aop.rowCount; r++) {
    const a = String(aop.getCell(r, 1).value ?? "").trim().toLowerCase();
    if (a === "total" || a.startsWith("total contract value")) {
      totalRow = r;
      break;
    }
    if (a && !/^[\d.a-z() ()]+$/i.test(a) && r > 5) {
      // stop scanning after the catalog ends; avoids picking unrelated notes far below
      if (r > 400) break;
    }
  }
  const lastDataRow = totalRow > 0 ? totalRow - 1 : aop.rowCount;

  const dynamicCols = [3, 8, 9, 10, 11, 12, 13, 14];
  for (let r = 9; r <= lastDataRow; r++) {
    const raw = aop.getCell(r, 1).value;
    const norm = RNAME(raw);
    if (!norm) continue;
    const st = stageByNorm.get(norm);
    if (st) {
      const mr = modelRowByStage.get(st.id);
      const item = contractItems.find((i) => i.id === st.item_id);
      if (!item || item.active === false) {
        for (const c of dynamicCols) aop.getCell(r, c).value = 0;
        aop.getRow(r).hidden = true;
        continue;
      }
      if (mr) {
        aop.getCell(r, 3).value = mr.C;
        aop.getCell(r, 8).value = mr.H;
        aop.getCell(r, 9).value = mr.I;
        aop.getCell(r, 10).value = mr.J;
        aop.getCell(r, 11).value = mr.K;
        aop.getCell(r, 12).value = mr.L;
        aop.getCell(r, 13).value = mr.M;
        aop.getCell(r, 14).value = mr.N;
      }
      continue;
    }
    const item = itemByNorm.get(norm);
    if (item && item.active === false) {
      for (const c of dynamicCols) aop.getCell(r, c).value = 0;
      aop.getRow(r).hidden = true;
      continue;
    }
    // Item/group header rows sometimes contain shared formula clones; replace them with 0
    // so overwriting their master cells does not leave dangling shared formulas.
    for (const c of dynamicCols) {
      const cell = aop.getCell(r, c);
      const model = (cell as any).model;
      if (model && (model.type === 6 || model.formula || model.sharedFormula)) {
        cell.value = 0;
      }
    }
  }

  if (totalRow > 0) {
    aop.getCell(totalRow, 8).value = totals.contractValue;
    aop.getCell(totalRow, 12).value = totals.prevTaxable;
    aop.getCell(totalRow, 13).value = totals.taxable;
    aop.getCell(totalRow, 14).value = totals.cumulativeTaxable;
  }
}

interface PrintRow {
  kind: "item" | "stage";
  item: BillingItem;
  row?: BillModel["rows"][number];
}

function rebuildPrintAbstract(args: {
  sheet: Worksheet;
  contract: BillingContract;
  bill: BillingBill;
  model: BillModel;
  totals: BillTotals;
  aopInvoice: string;
  isPe: boolean;
}) {
  const { sheet, bill, model, totals, aopInvoice, isPe } = args;
  const maxCols = isPe ? 8 : 14;
  const dataStart = isPe ? 5 : 9;

  let totalRow = 0;
  for (let r = dataStart; r <= sheet.rowCount; r++) {
    const a = String(sheet.getCell(r, 1).value ?? "").trim().toLowerCase();
    if (a.startsWith("total contract value")) {
      totalRow = r;
      break;
    }
  }

  // Update header fields on both print sheets.
  if (isPe) {
    // PE Sheet1 has no invoice header block in the printed template; keep its 3-row table header.
  } else {
    sheet.getCell("I4").value = `INVOICE NO:- ${aopInvoice}`;
    sheet.getCell("I6").value = templatePeriodText(bill.period_start, bill.period_end);
  }

  const itemStyleRow = isPe ? 5 : 9;
  const stageStyleRow = isPe ? 6 : 10;
  const itemHeight = sheet.getRow(itemStyleRow).height;
  const stageHeight = sheet.getRow(stageStyleRow).height;
  const snapshotStyleRow = (row: number) =>
    Array.from({ length: maxCols }, (_, i) =>
      JSON.parse(JSON.stringify(sheet.getCell(row, i + 1).style ?? {})),
    );
  const itemStyleSnapshot = snapshotStyleRow(itemStyleRow);
  const stageStyleSnapshot = snapshotStyleRow(stageStyleRow);

  const claimedItems = model.items
    .filter((m) => m.rows.some((r) => Math.abs(r.J) > 1e-9 || Math.abs(r.M) > 1e-9))
    .sort((a, b) => (a.item.sort_order ?? 0) - (b.item.sort_order ?? 0));

  const outRows: PrintRow[] = [];
  for (const m of claimedItems) {
    if (m.item.active === false) continue;
    outRows.push({ kind: "item", item: m.item });
    for (const stRow of m.rows) {
      if (isPe && Math.abs(stRow.J) <= 1e-9 && Math.abs(stRow.M) <= 1e-9) continue;
      outRows.push({ kind: "stage", item: m.item, row: stRow });
    }
  }

  const oldMaxRow = Math.max(sheet.rowCount, totalRow > 0 ? sheet.rowCount : dataStart + outRows.length - 1);
  const existingMerges = ((sheet as any).model?.merges as string[] | undefined) ?? [];
  const tailStartTemplate = totalRow > 0 ? totalRow : 0;
  const tailMerges = existingMerges.filter((rg) => decodeRange(rg).r1 >= tailStartTemplate && tailStartTemplate > 0);

  // Snapshot total/signature block (LMC AOP_for Print) before clearing.
  const tailRows: { height?: number; cells: { value: any; style: any }[] }[] = [];
  if (totalRow > 0) {
    for (let r = totalRow; r <= oldMaxRow; r++) {
      const cells: { value: any; style: any }[] = [];
      for (let c = 1; c <= maxCols; c++) {
        const cell = sheet.getCell(r, c);
        cells.push({ value: cell.value, style: JSON.parse(JSON.stringify(cell.style ?? {})) });
      }
      tailRows.push({ height: sheet.getRow(r).height, cells });
    }
  }

  // Clear the whole dynamic area and its merges.
  for (const rg of existingMerges) {
    if (decodeRange(rg).r1 >= dataStart) {
      try {
        sheet.unMergeCells(rg);
      } catch {
        // ignore malformed merge
      }
    }
  }
  for (let r = dataStart; r <= Math.max(oldMaxRow, dataStart + outRows.length + 5); r++) {
    for (let c = 1; c <= maxCols; c++) clearCell(sheet, r, c);
  }

  // Write item/stage rows using the template row styles captured before clearing.
  outRows.forEach((entry, idx) => {
    const dstRow = dataStart + idx;
    const styleSnap = entry.kind === "item" ? itemStyleSnapshot : stageStyleSnapshot;
    for (let c = 1; c <= maxCols; c++) {
      sheet.getCell(dstRow, c).style = JSON.parse(JSON.stringify(styleSnap[c - 1] ?? {}));
    }
    sheet.getRow(dstRow).height = entry.kind === "item" ? itemHeight : stageHeight;
    if (entry.kind === "item") {
      sheet.getCell(dstRow, 1).value = entry.item.code;
      sheet.getCell(dstRow, 2).value = entry.item.title;
      return;
    }
    const r = entry.row!;
    const st = r.stage;
    sheet.getCell(dstRow, 1).value = st.code;
    sheet.getCell(dstRow, 2).value = st.description ?? "";
    if (isPe) {
      // PE print abstract lists only this-bill claimed stages with this-bill qty/amount.
      sheet.getCell(dstRow, 3).value = r.J;
      sheet.getCell(dstRow, 4).value = st.uom ?? entry.item.uom ?? "";
      sheet.getCell(dstRow, 5).value = num(st.base_rate);
      sheet.getCell(dstRow, 6).value = num(st.percent);
      sheet.getCell(dstRow, 7).value = num(st.payable_rate);
      sheet.getCell(dstRow, 8).value = r.M;
    } else {
      sheet.getCell(dstRow, 3).value = r.C;
      sheet.getCell(dstRow, 4).value = st.uom ?? entry.item.uom ?? "";
      sheet.getCell(dstRow, 5).value = num(st.base_rate);
      sheet.getCell(dstRow, 6).value = num(st.percent);
      sheet.getCell(dstRow, 7).value = num(st.payable_rate);
      sheet.getCell(dstRow, 8).value = r.H;
      sheet.getCell(dstRow, 9).value = r.I;
      sheet.getCell(dstRow, 10).value = r.J;
      sheet.getCell(dstRow, 11).value = r.K;
      sheet.getCell(dstRow, 12).value = r.L;
      sheet.getCell(dstRow, 13).value = r.M;
      sheet.getCell(dstRow, 14).value = r.N;
    }
  });

  let lastRow = dataStart + outRows.length - 1;
  if (tailRows.length > 0) {
    const newTailStart = dataStart + outRows.length;
    const delta = newTailStart - totalRow;
    tailRows.forEach((trow, j) => {
      const dstRow = newTailStart + j;
      if (trow.height != null) sheet.getRow(dstRow).height = trow.height;
      trow.cells.forEach((c, idx) => {
        const cell = sheet.getCell(dstRow, idx + 1);
        cell.value = c.value;
        cell.style = JSON.parse(JSON.stringify(c.style ?? {}));
      });
    });
    for (const rg of tailMerges) {
      const d = decodeRange(rg);
      const shifted = `${encodeCell(d.r1 + delta, d.c1)}:${encodeCell(d.r2 + delta, d.c2)}`;
      try {
        sheet.mergeCells(shifted);
      } catch {
        // ignore duplicate/malformed merge
      }
    }
    // Overwrite total row values with live totals.
    const tr = newTailStart;
    sheet.getCell(tr, 1).value = "Total Contract Value";
    for (let c = 2; c <= maxCols; c++) {
      if (c !== 8 && c !== 12 && c !== 13 && c !== 14) sheet.getCell(tr, c).value = null;
    }
    sheet.getCell(tr, 8).value = totals.contractValue;
    sheet.getCell(tr, 12).value = totals.prevTaxable;
    sheet.getCell(tr, 13).value = totals.taxable;
    sheet.getCell(tr, 14).value = totals.cumulativeTaxable;
    lastRow = newTailStart + tailRows.length - 1;
  }

  if (isPe) {
    sheet.pageSetup.printArea = `A3:H${Math.max(3, lastRow)}`;
  } else {
    sheet.pageSetup.printArea = `A1:N${Math.max(1, lastRow)}`;
  }
}

function addMeasurementSheet(args: {
  wb: Workbook;
  usedNames: Set<string>;
  contract: BillingContract;
  bill: BillingBill;
  item: BillingItem;
  itemClaims: BillingClaimLine[];
  entryById: Map<string, BillingWorkEntry>;
  siteAliasMap: Map<string, string>;
  locName: Map<string, string>;
  logos: TemplateImage[];
  periodText: string;
}) {
  const {
    wb,
    usedNames,
    contract,
    bill,
    item,
    itemClaims,
    entryById,
    siteAliasMap,
    locName,
    logos,
    periodText,
  } = args;
  const entryIds = [...new Set(itemClaims.map((c) => c.entry_id))];
  const itemEntries = entryIds
    .map((id) => entryById.get(id))
    .filter(Boolean) as BillingWorkEntry[];
  if (itemEntries.length === 0) return;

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
  const flatMode = flatRows.length > 0;
  const sheet = wb.addWorksheet(sanitizeSheetName(`MS ${item.code}`, usedNames), {
    properties: { defaultRowHeight: 18 },
  });
  const nCols = flatMode ? 11 : 7;
  const lastColLetter = flatMode ? "K" : "G";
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
    : [
        { width: 6 },
        { width: 30 },
        { width: 26 },
        { width: 13 },
        { width: 12 },
        { width: 9 },
        { width: 28 },
      ];

  // Template-style top logo band (3 logos from the printed template).
  sheet.getRow(1).height = 81;
  logos.forEach((logo, idx) => {
    const col = idx === 0 ? 0.12 : idx === 1 ? (flatMode ? 4.1 : 2.35) : flatMode ? 8.1 : 4.55;
    sheet.addImage(logo.id, {
      tl: { col, row: 0.06 } as never,
      ext: { width: logo.width, height: logo.height },
      editAs: "oneCell",
    } as never);
  });

  mergeText(sheet, `A2:${lastColLetter}2`, "MEASUREMENT SHEET", {
    bold: true,
    size: 14,
    align: "center",
  });
  sheet.getRow(2).height = 22;
  mergeText(sheet, `A3:${lastColLetter}3`, `SOR ITEM NO: ${item.code}`, {
    bold: true,
    align: "left",
  });
  mergeText(sheet, `A4:${lastColLetter}4`, item.title, {
    bold: true,
    align: "left",
    wrap: true,
  });
  sheet.getRow(4).height = 28;
  mergeText(sheet, `A5:${lastColLetter}5`, contract.project_name ?? "", { size: 9 });
  mergeText(sheet, `A6:${lastColLetter}6`, `CLIENT: ${contract.client_name ?? "GAIL Gas Limited"}`, {
    size: 9,
  });
  mergeText(
    sheet,
    `A7:${lastColLetter}7`,
    `CONSULTANT: ${contract.consultant_name ?? "M/s Resonance Energy Pvt Ltd"}`,
    { size: 9 },
  );
  mergeText(sheet, `A8:${lastColLetter}8`, `CONTRACTOR: ${contract.contractor_name ?? ""}`, {
    size: 9,
  });
  mergeText(
    sheet,
    `A9:${lastColLetter}9`,
    `${contract.loa_text ?? ""}   |   ${bill.ra_no}   |   ${periodText}`,
    { size: 9 },
  );
  sheet.getRow(9).height = 26;

  const headerRow = 10;
  if (flatMode) {
    const h = [
      "S. No.",
      "Address",
      "Inspection report No.",
      "House No.",
      "Date",
      item.flat_source === "gi_length" || item.flat_source === "mlc_length"
        ? "Length (m)"
        : "Qty",
      "BP No.",
      "Meter No.",
      "Meter Make",
      "LHS/RHS",
      "Remark",
    ];
    h.forEach((x, i) => (sheet.getCell(headerRow, i + 1).value = x));
    styleRange(sheet, headerRow, 1, headerRow, nCols, {
      bold: true,
      fill: COLORS.lightGray,
      border: true,
      align: "center",
      wrap: true,
    });
    let sr = headerRow + 1;
    let total = 0;
    flatRows.forEach(({ row, entry }, idx) => {
      sheet.getCell(sr, 1).value = idx + 1;
      sheet.getCell(sr, 2).value =
        row.address ??
        siteAliasMap.get(entry.location_id ?? "") ??
        locName.get(entry.location_id ?? "") ??
        "";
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
      styleRange(sheet, sr, 1, sr, nCols, { border: true, wrap: true });
      sheet.getRow(sr).height = 24;
      sr++;
    });
    sheet.getCell(sr, 4).value = "Total";
    const tQ = sheet.getCell(sr, 6);
    tQ.value = total;
    tQ.numFmt = "#,##0.000";
    styleRange(sheet, sr, 1, sr, nCols, {
      bold: true,
      fill: COLORS.lightGray,
      border: true,
    });
    mergeText(
      sheet,
      `A${sr + 2}:${lastColLetter}${sr + 2}`,
      "Certified that the work is done as per drawings, specifications and approved deviations.",
      { size: 9 },
    );
    sheet.getCell(sr + 4, 1).value = (contract.contractor_name ?? "").replace(/^M\/s\.?\s*/i, "").toUpperCase();
    sheet.getCell(sr + 4, 5).value = `For ${(contract.consultant_name ?? "Resonance Energy Pvt Ltd").toUpperCase()}`;
    sheet.getCell(sr + 4, 9).value = `For ${(contract.client_name ?? "GAIL Gas Limited").toUpperCase()}`;
    styleRange(sheet, sr + 4, 1, sr + 4, nCols, { bold: true });
    sheet.getCell(sr + 5, 1).value = "Sign:";
    sheet.getCell(sr + 5, 5).value = "Sign:";
    sheet.getCell(sr + 5, 9).value = "Sign:";
    sheet.getCell(sr + 6, 1).value = "Date:";
    sheet.getCell(sr + 6, 5).value = "Date:";
    sheet.getCell(sr + 6, 9).value = "Date:";
    sheet.getCell(sr + 7, 1).value = "Name :";
    sheet.getCell(sr + 7, 2).value = contract.contractor_sign_name ?? "";
    sheet.getCell(sr + 7, 5).value = "Name :";
    sheet.getCell(sr + 7, 9).value = "Name :";
  } else {
    const h = ["S. No.", "Address", "Inspection Report No.", "Date", "Quantity", "UOM", "Remarks"];
    h.forEach((x, i) => (sheet.getCell(headerRow, i + 1).value = x));
    styleRange(sheet, headerRow, 1, headerRow, nCols, {
      bold: true,
      fill: COLORS.lightGray,
      border: true,
      align: "center",
      wrap: true,
    });
    let sr = headerRow + 1;
    let total = 0;
    manualRows.forEach((e, idx) => {
      sheet.getCell(sr, 1).value = idx + 1;
      sheet.getCell(sr, 2).value =
        siteAliasMap.get(e.location_id ?? "") ?? locName.get(e.location_id ?? "") ?? "";
      sheet.getCell(sr, 3).value = e.inspection_report_no ?? "";
      sheet.getCell(sr, 4).value = prettyDate(e.work_date);
      const q = sheet.getCell(sr, 5);
      q.value = num(e.qty);
      q.numFmt = "#,##0.000";
      total += num(e.qty);
      sheet.getCell(sr, 6).value = e.uom ?? item.uom ?? "";
      sheet.getCell(sr, 7).value = e.remarks ?? "";
      styleRange(sheet, sr, 1, sr, nCols, { border: true, wrap: true });
      sheet.getRow(sr).height = 24;
      sr++;
    });
    sheet.getCell(sr, 4).value = "Total";
    const tQ = sheet.getCell(sr, 5);
    tQ.value = total;
    tQ.numFmt = "#,##0.000";
    styleRange(sheet, sr, 1, sr, nCols, {
      bold: true,
      fill: COLORS.lightGray,
      border: true,
    });
    mergeText(
      sheet,
      `A${sr + 2}:${lastColLetter}${sr + 2}`,
      "Certified that the work is done as per drawings, specifications and approved deviations.",
      { size: 9 },
    );
    sheet.getCell(sr + 4, 1).value = (contract.contractor_name ?? "").replace(/^M\/s\.?\s*/i, "").toUpperCase();
    sheet.getCell(sr + 4, 3).value = `For ${(contract.consultant_name ?? "Resonance Energy Pvt Ltd").toUpperCase()}`;
    sheet.getCell(sr + 4, 6).value = `For ${(contract.client_name ?? "GAIL Gas Limited").toUpperCase()}`;
    styleRange(sheet, sr + 4, 1, sr + 4, nCols, { bold: true });
    sheet.getCell(sr + 5, 1).value = "Sign:";
    sheet.getCell(sr + 5, 3).value = "Sign:";
    sheet.getCell(sr + 5, 6).value = "Sign:";
    sheet.getCell(sr + 6, 1).value = "Date:";
    sheet.getCell(sr + 6, 3).value = "Date:";
    sheet.getCell(sr + 6, 6).value = "Date:";
    sheet.getCell(sr + 7, 1).value = "Name :";
    sheet.getCell(sr + 7, 2).value = contract.contractor_sign_name ?? "";
    sheet.getCell(sr + 7, 3).value = "Name :";
    sheet.getCell(sr + 7, 6).value = "Name :";
  }
  sheet.pageSetup = {
    orientation: flatMode ? "landscape" : "portrait",
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
    paperSize: 9,
  };
  sheet.pageSetup.printArea = `A1:${lastColLetter}${sheet.rowCount}`;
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
  sahaj?: {
    flats: SahajFlatRow[];
    assignedBps: string[];
    tracker: SahajTrackerRow[];
  };
}

export async function buildBillingWorkbook(args: BuildBillingWorkbookArgs): Promise<Blob> {
  const { contract, bill, model, allItems, allStages, entries, claimLines, requiredDocs, sahaj } = args;
  const { totals } = model;
  const isDraft = bill.status === "open" || bill.status === "ready";
  const ckey = contract.key;
  const isPe = contract.work_type === "PE";
  const printName = isPe ? "Sheet1" : "AOP_for Print";

  const siteAliasMap = new Map(
    args.siteAliases.filter((a) => a.contract_key === ckey).map((a) => [a.location_id, a.alias]),
  );
  const locName = new Map(args.locations.map((l) => [l.id, l.name]));
  const itemById = new Map(allItems.filter((i) => i.contract_key === ckey).map((i) => [i.id, i]));
  const stageById = new Map(allStages.filter((s) => s.contract_key === ckey).map((s) => [s.id, s]));
  const entryById = new Map(entries.map((e) => [e.id, e]));
  const periodText = templatePeriodText(bill.period_start, bill.period_end);
  const submission = bill.submission_date ?? new Date().toISOString().slice(0, 10);
  const invoiceNo =
    bill.gst_invoice_no ??
    `${contract.gst_invoice_prefix ?? "GG/RA-"}${String(bill.ra_seq).padStart(2, "0")}`;
  const aopInvoice = `${contract.aop_invoice_prefix ?? "AK/GGL/RA-"}${String(bill.ra_seq).padStart(2, "0")}`;

  const wb = await loadTemplateWorkbook(contract);
  wb.creator = "GAIL Attendance Register";
  wb.company = contract.contractor_name ?? "";
  wb.title = `${bill.ra_no} · ${contract.name}`;
  wb.calcProperties.fullCalcOnLoad = true;

  const mop = wb.getWorksheet("MOP");
  const gst = wb.getWorksheet("GST Invoice");
  const abs = wb.getWorksheet(printName);
  const aop = wb.getWorksheet("AOP");
  if (!mop || !gst || !abs || !aop) {
    throw new Error("Template workbook is missing one of the required sheets.");
  }
  const logos = logosFromMop(mop);

  const keepNames = new Set(["MOP", "GST Invoice", printName, "AOP"]);
  for (const ws of [...wb.worksheets]) {
    if (!keepNames.has(ws.name)) wb.removeWorksheet(ws.id);
  }

  updateMop({ mop, contract, bill, totals, isDraft, submission });
  updateGstInvoice({ gst, contract, bill, totals, submission, invoiceNo });
  updateAop({
    aop,
    model,
    allItems,
    allStages,
    totals,
    aopInvoice,
    bill,
  });
  rebuildPrintAbstract({
    sheet: abs,
    contract,
    bill,
    model,
    totals,
    aopInvoice,
    isPe,
  });

  /* ---------------------------------------------------------------- */
  /* Claims register                                                   */
  /* ---------------------------------------------------------------- */
  const usedNames = new Set(wb.worksheets.map((w) => w.name.toLowerCase()));
  const claims = wb.addWorksheet(sanitizeSheetName("Claims", usedNames), {
    properties: { defaultRowHeight: 18 },
  });
  claims.columns = [
    { width: 18 },
    { width: 12 },
    { width: 40 },
    { width: 24 },
    { width: 10 },
    { width: 10 },
    { width: 10 },
    { width: 12 },
    { width: 14 },
  ];
  mergeText(claims, "A1:I1", `${bill.ra_no} · Claims register${isDraft ? " (DRAFT)" : ""}`, {
    bold: true,
    size: 13,
    fill: COLORS.navy,
    color: COLORS.white,
  });
  const claimHead = ["Site", "Item", "Item Description", "Stage", "%", "Date", "Qty", "Rate", "Amount"];
  claimHead.forEach((h, i) => (claims.getCell(3, i + 1).value = h));
  styleRange(claims, 3, 1, 3, 9, {
    bold: true,
    fill: COLORS.lightBlue,
    border: true,
    align: "center",
  });
  let cr = 4;
  const billClaims = claimLines.filter((c) => c.bill_id === bill.id);
  for (const c of billClaims) {
    const e = entryById.get(c.entry_id);
    const item = itemById.get(c.item_id);
    const st = stageById.get(c.stage_id);
    const site = c.location_id
      ? siteAliasMap.get(c.location_id) ?? locName.get(c.location_id) ?? "Site"
      : "—";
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
  const docSheet = wb.addWorksheet(sanitizeSheetName("Documents", usedNames), {
    properties: { defaultRowHeight: 18 },
  });
  docSheet.columns = [
    { width: 8 },
    { width: 34 },
    { width: 24 },
    { width: 14 },
    { width: 26 },
    { width: 26 },
    { width: 14 },
  ];
  mergeText(docSheet, "A1:G1", `${bill.ra_no} · Required supporting documents${isDraft ? " (DRAFT)" : ""}`, {
    bold: true,
    size: 13,
    fill: COLORS.navy,
    color: COLORS.white,
  });
  const dHead = ["#", "Document", "Site", "Item", "Flat / Entry", "Status", "File"];
  dHead.forEach((h, i) => (docSheet.getCell(3, i + 1).value = h));
  styleRange(docSheet, 3, 1, 3, 7, {
    bold: true,
    fill: COLORS.lightBlue,
    border: true,
    align: "center",
  });
  if (requiredDocs.length === 0) {
    mergeText(docSheet, "A4:G4", "No documents required for the claimed items in this bill.", {
      border: true,
    });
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
      docSheet.getCell(r, 7).value =
        d.doc?.file_name ?? (d.source === "app_form" ? "Form scan in app" : "");
      styleRange(docSheet, r, 1, r, 7, {
        border: true,
        wrap: true,
        fill: d.satisfied ? undefined : "FFFFF2CC",
      });
    });
    const tr = 4 + requiredDocs.length;
    const attached = requiredDocs.filter((d) => d.satisfied).length;
    docSheet.getCell(tr + 1, 2).value = `Attached ${attached} of ${requiredDocs.length} required documents`;
    styleRange(docSheet, tr + 1, 1, tr + 1, 7, { bold: true });
  }

  /* ---------------------------------------------------------------- */
  /* Sahaj tracker sheet (flats in this bill)                          */
  /* ---------------------------------------------------------------- */
  const sahajSheet = wb.addWorksheet(sanitizeSheetName("Sahaj_Tracker", usedNames), {
    properties: { defaultRowHeight: 18 },
  });
  sahajSheet.columns = [
    { width: 22 },
    { width: 16 },
    { width: 14 },
    { width: 24 },
    { width: 16 },
    { width: 12 },
    { width: 12 },
    { width: 13 },
    { width: 18 },
    { width: 18 },
    { width: 11 },
    { width: 13 },
    { width: 13 },
    { width: 15 },
    { width: 28 },
  ];
  mergeText(
    sahajSheet,
    "A1:O1",
    `${bill.ra_no} · Sahaj upload tracker${isDraft ? " (DRAFT)" : ""}`,
    { bold: true, size: 13, fill: COLORS.navy, color: COLORS.white },
  );
  const shHead = [
    "Site",
    "BP No",
    "Flat",
    "Consumer",
    "Meter No",
    "Meter photo",
    "JMR scan",
    "BP assigned",
    "Meter details",
    "Meter photo sent",
    "GI ready",
    "RFC mail",
    "RFC approved",
    "JMR uploaded",
    "Notes / pending",
  ];
  shHead.forEach((h, i) => (sahajSheet.getCell(3, i + 1).value = h));
  styleRange(sahajSheet, 3, 1, 3, 15, {
    bold: true,
    fill: COLORS.lightBlue,
    border: true,
    align: "center",
    wrap: true,
  });
  const shFlats = sahaj?.flats ?? [];
  const assignedSet = new Set((sahaj?.assignedBps ?? []).map((b) => String(b).trim()));
  const trackerMap = new Map(
    (sahaj?.tracker ?? []).map((t) => [trackerKey(t.location_id, t.flat_number ?? ""), t]),
  );
  if (shFlats.length === 0) {
    mergeText(sahajSheet, "A4:H4", "No flats found in this bill.", { border: true });
  } else {
    shFlats.forEach((f, idx) => {
      const r = 4 + idx;
      const t = trackerMap.get(trackerKey(f.locationId, f.flatNumber));
      const assigned = !!f.bpNumber && assignedSet.has(f.bpNumber);
      const yes = (v: boolean) => (v ? "Yes" : "No");
      const vals = [
        f.siteName,
        f.bpNumber || "MISSING",
        f.flatNumber,
        f.consumerName,
        f.meterNumber,
        f.meterPhotoPath ? "Available" : "Missing",
        f.formPhotoPath ? "Available" : "Missing",
        yes(assigned),
        yes(!!t?.meter_details_done),
        yes(!!t?.meter_photo_uploaded),
        yes(!!t?.gi_ready),
        yes(!!t?.rfc_mail_sent),
        yes(!!t?.rfc_approved),
        yes(!!t?.gail_form_uploaded),
        "",
      ];
      const pending: string[] = [];
      if (!assigned) pending.push("BP not assigned");
      if (!f.bpNumber) pending.push("BP number missing");
      if (!f.meterPhotoPath) pending.push("Meter photo missing in app");
      if (!f.formPhotoPath) pending.push("JMR scan missing in app");
      if (!t?.gail_form_uploaded) pending.push("JMR upload pending");
      vals[14] = pending.join("; ");
      vals.forEach((v, ci) => (sahajSheet.getCell(r, ci + 1).value = v));
      const rowFill = !assigned || !f.bpNumber
        ? "FFFFF2CC"
        : t?.gail_form_uploaded && t?.rfc_approved
          ? "FFE2EFDA"
          : undefined;
      styleRange(sahajSheet, r, 1, r, 15, {
        border: true,
        wrap: true,
        fill: rowFill,
      });
    });
  }
  sahajSheet.pageSetup = { orientation: "landscape", fitToPage: true, fitToWidth: 1 };

  /* ---------------------------------------------------------------- */
  /* Measurement sheets for claimed items (template-style with logos) */
  /* ---------------------------------------------------------------- */
  const claimedItemIds = [...new Set(billClaims.map((c) => c.item_id))];
  for (const itemId of claimedItemIds) {
    const item = itemById.get(itemId);
    if (!item) continue;
    const itemClaims = billClaims.filter((c) => c.item_id === itemId);
    addMeasurementSheet({
      wb,
      usedNames,
      contract,
      bill,
      item,
      itemClaims,
      entryById,
      siteAliasMap,
      locName,
      logos,
      periodText,
    });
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
