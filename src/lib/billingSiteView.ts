import {
  num,
  shortTitle,
  type BillingBill,
  type BillingClaimLine,
  type BillingItem,
  type BillingLocation,
  type BillingOpeningRow,
  type BillingSiteAlias,
  type BillingWorkEntry,
  type BillModel,
} from "./billing";
import type { MeterRecord, SiteFlat } from "./types";

export interface SiteItemLine {
  itemId: string;
  code: string;
  name: string;
  qty: number;
  uom: string;
  amount: number;
}

export interface SiteFlatLine {
  key: string;
  flatLabel: string;
  bpNo: string;
  meterNo: string;
  make: string;
  side: string;
  giM: number;
  mlcM: number;
  claimedItems: string[];
}

export interface SiteEntryLine {
  key: string;
  date: string;
  itemCode: string;
  itemName: string;
  qty: number;
  uom: string;
  inspection: string;
  remarks: string;
  amount: number;
}

export interface SiteClaimGroup {
  key: string;
  siteName: string;
  amount: number;
  flatCount: number;
  items: SiteItemLine[];
  flats: SiteFlatLine[];
  entries: SiteEntryLine[];
}

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

export function computeSiteBreakdown(args: {
  bill: BillingBill;
  contractKey: string;
  model: BillModel;
  claimLines: BillingClaimLine[];
  entries: BillingWorkEntry[];
  items: BillingItem[];
  locations: BillingLocation[];
  siteAliases: BillingSiteAlias[];
  flats: SiteFlat[];
  records: MeterRecord[];
  openingRows: BillingOpeningRow[];
}): SiteClaimGroup[] {
  const {
    bill,
    contractKey,
    model,
    claimLines,
    entries,
    items,
    locations,
    siteAliases,
    flats,
    records,
    openingRows,
  } = args;
  const contractItems = items.filter((i) => i.contract_key === contractKey && i.active !== false);
  const itemByCode = new Map(contractItems.map((i) => [i.code, i]));
  const itemById = new Map(contractItems.map((i) => [i.id, i]));
  const itemSort = new Map(contractItems.map((i) => [i.id, i.sort_order ?? 0]));
  const locName = new Map(locations.map((l) => [l.id, l.name]));
  const aliasToLoc = new Map(
    siteAliases
      .filter((a) => a.contract_key === contractKey)
      .map((a) => [norm(a.alias), a.location_id]),
  );
  const recByFlat = new Map(records.map((r) => [r.site_flat_id, r]));
  const flatById = new Map(flats.map((f) => [f.id, f]));
  const flatByLocHouse = new Map<string, SiteFlat>();
  const flatByLocBp = new Map<string, SiteFlat>();
  for (const f of flats) {
    if (f.flat_number) flatByLocHouse.set(`${f.location_id}|${norm(f.flat_number)}`, f);
    if (f.bp_number) flatByLocBp.set(`${f.location_id}|${norm(f.bp_number)}`, f);
  }

  const sortItems = (list: SiteItemLine[]) =>
    list.sort((a, b) => (itemSort.get(a.itemId) ?? 0) - (itemSort.get(b.itemId) ?? 0));

  /* ---------------------------------------------------------------- */
  /* Baseline RA-01: from imported opening measurement rows            */
  /* ---------------------------------------------------------------- */
  if (model.baseline) {
    const rows = openingRows.filter(
      (r) =>
        r.contract_key === contractKey &&
        num(r.qty) > 0 &&
        !!r.item_code &&
        itemByCode.has(r.item_code),
    );
    const totalQtyByItem = new Map<string, number>();
    for (const r of rows) {
      const code = r.item_code!;
      totalQtyByItem.set(code, (totalQtyByItem.get(code) ?? 0) + num(r.qty));
    }

    const bySite = new Map<string, BillingOpeningRow[]>();
    for (const r of rows) {
      const alias = (r.site_alias ?? "—").trim();
      const list = bySite.get(alias) ?? [];
      list.push(r);
      bySite.set(alias, list);
    }

    const modelByItemCode = new Map(model.items.map((m) => [m.item.code, m]));
    const groups: SiteClaimGroup[] = [];
    for (const [alias, siteRows] of bySite) {
      const locId = aliasToLoc.get(norm(alias)) ?? null;
      const siteName = (locId ? locName.get(locId) : null) ?? alias;
      const qtyByCode = new Map<string, number>();
      for (const r of siteRows) {
        qtyByCode.set(r.item_code!, (qtyByCode.get(r.item_code!) ?? 0) + num(r.qty));
      }

      const items: SiteItemLine[] = [];
      for (const [code, qty] of qtyByCode) {
        const item = itemByCode.get(code)!;
        const total = totalQtyByItem.get(code) ?? 0;
        const share = total > 0 ? qty / total : 0;
        const amount = (modelByItemCode.get(code)?.M ?? 0) * share;
        items.push({
          itemId: item.id,
          code: item.code,
          name: shortTitle(item),
          qty,
          uom: item.uom ?? "",
          amount,
        });
      }
      sortItems(items);

      const flatMap = new Map<string, SiteFlatLine & { claimedSet: Set<string> }>();
      const entryAgg = new Map<
        string,
        { date: string; itemCode: string; itemName: string; qty: number; uom: string; inspection: string; remarks: string; amount: number }
      >();
      for (const r of siteRows) {
        const code = r.item_code!;
        const item = itemByCode.get(code)!;
        const house = r.house_no ?? "";
        const bp = r.bp_no ?? "";
        const meter = r.meter_no ?? "";
        const total = totalQtyByItem.get(code) ?? 0;
        const share = total > 0 ? num(r.qty) / total : 0;
        const rowAmount = (modelByItemCode.get(code)?.M ?? 0) * share;
        if (house) {
          const key = `h:${norm(house)}`;
          let line = flatMap.get(key);
          if (!line) {
            const flat =
              (locId ? flatByLocHouse.get(`${locId}|${norm(house)}`) : undefined) ??
              (locId ? flatByLocBp.get(`${locId}|${norm(bp)}`) : undefined);
            const rec = flat ? recByFlat.get(flat.id) : undefined;
            line = {
              key,
              flatLabel: house || flat?.flat_number || bp || meter || "Flat",
              bpNo: bp || flat?.bp_number || "",
              meterNo: meter || rec?.meter_reading || "",
              make: rec?.meter_make ?? "",
              side: rec?.meter_side ?? "",
              giM: 0,
              mlcM: 0,
              claimedItems: [],
              claimedSet: new Set<string>(),
            };
            flatMap.set(key, line);
          }
          if (!line.bpNo && bp) line.bpNo = bp;
          if (!line.meterNo && meter) line.meterNo = meter;
          if (code.startsWith("13.2")) line.giM += num(r.qty);
          if (code === "16") line.mlcM += num(r.qty);
          line.claimedSet.add(code);
        } else {
          const inspection = r.inspection_report_no ?? "";
          const date = r.work_date ?? "";
          const rd = r.row_data ?? {};
          const remarks = rd["Remark"] ?? rd["REMARKS"] ?? rd["remark"] ?? "";
          const key = `${code}|${inspection}|${date}`;
          const cur = entryAgg.get(key) ?? {
            date,
            itemCode: code,
            itemName: shortTitle(item),
            qty: 0,
            uom: item.uom ?? "",
            inspection,
            remarks: String(remarks),
            amount: 0,
          };
          cur.qty += num(r.qty);
          cur.amount += rowAmount;
          entryAgg.set(key, cur);
        }
      }

      const flatsOut: SiteFlatLine[] = [...flatMap.values()]
        .map((f) => ({
          key: f.key,
          flatLabel: f.flatLabel,
          bpNo: f.bpNo,
          meterNo: f.meterNo,
          make: f.make,
          side: f.side,
          giM: f.giM,
          mlcM: f.mlcM,
          claimedItems: [...f.claimedSet].sort((a, b) =>
            (itemByCode.get(a)?.sort_order ?? 0) - (itemByCode.get(b)?.sort_order ?? 0),
          ),
        }))
        .sort((a, b) => a.flatLabel.localeCompare(b.flatLabel, undefined, { numeric: true }));

      const entriesOut: SiteEntryLine[] = [...entryAgg.entries()]
        .map(([key, e]) => ({ key, ...e }))
        .sort(
          (a, b) =>
            (a.date ?? "").localeCompare(b.date ?? "") || a.itemCode.localeCompare(b.itemCode),
        );

      groups.push({
        key: locId ?? `alias:${norm(alias)}`,
        siteName,
        amount: items.reduce((s, i) => s + i.amount, 0),
        flatCount: flatsOut.length,
        items,
        flats: flatsOut,
        entries: entriesOut,
      });
    }
    return groups.sort((a, b) => a.siteName.localeCompare(b.siteName));
  }

  /* ---------------------------------------------------------------- */
  /* Normal bills: from claim lines + work entries                     */
  /* ---------------------------------------------------------------- */
  const billClaims = claimLines.filter((c) => c.bill_id === bill.id);
  if (billClaims.length === 0) return [];
  const entryById = new Map(entries.map((e) => [e.id, e]));
  const bySite = new Map<string, BillingClaimLine[]>();
  for (const c of billClaims) {
    const key = c.location_id ?? "__unassigned";
    const list = bySite.get(key) ?? [];
    list.push(c);
    bySite.set(key, list);
  }

  const groups: SiteClaimGroup[] = [];
  for (const [siteKey, claims] of bySite) {
    const siteName =
      siteKey === "__unassigned"
        ? "RA-01 baseline / unassigned"
        : locName.get(siteKey) ?? "Site";
    const amount = claims.reduce((s, c) => s + num(c.amount), 0);
    const claimAmountByEntry = new Map<string, number>();
    for (const c of claims) {
      claimAmountByEntry.set(c.entry_id, (claimAmountByEntry.get(c.entry_id) ?? 0) + num(c.amount));
    }

    const itemAgg = new Map<string, { item: BillingItem; entryIds: Set<string>; amount: number }>();
    for (const [entryId, entryAmount] of claimAmountByEntry) {
      const e = entryById.get(entryId);
      const item = e ? itemById.get(e.item_id) : undefined;
      if (!e || !item) continue;
      const cur = itemAgg.get(item.id) ?? { item, entryIds: new Set<string>(), amount: 0 };
      cur.entryIds.add(entryId);
      cur.amount += entryAmount;
      itemAgg.set(item.id, cur);
    }
    const itemsOut: SiteItemLine[] = [...itemAgg.values()]
      .map((agg) => ({
        itemId: agg.item.id,
        code: agg.item.code,
        name: shortTitle(agg.item),
        qty: [...agg.entryIds].reduce(
          (s, id) => s + num(entryById.get(id)?.qty),
          0,
        ),
        uom: agg.item.uom ?? "",
        amount: agg.amount,
      }))
      .sort((a, b) => (itemSort.get(a.itemId) ?? 0) - (itemSort.get(b.itemId) ?? 0));

    const flatMap = new Map<string, SiteFlatLine & { claimedSet: Set<string> }>();
    const entryLines: SiteEntryLine[] = [];

    for (const [entryId, entryAmount] of claimAmountByEntry) {
      const e = entryById.get(entryId);
      if (!e) continue;
      const item = itemById.get(e.item_id);
      const rows = e.details?.rows ?? [];
      if (rows.length === 0) {
        entryLines.push({
          key: entryId,
          date: e.work_date,
          itemCode: item?.code ?? "",
          itemName: item ? shortTitle(item) : "",
          qty: num(e.qty),
          uom: e.uom ?? item?.uom ?? "",
          inspection: e.inspection_report_no ?? "",
          remarks: e.remarks ?? "",
          amount: entryAmount,
        });
        continue;
      }
      for (const row of rows) {
        const flat = row.flat_id ? flatById.get(row.flat_id) : undefined;
        const rec = flat ? recByFlat.get(flat.id) : undefined;
        const key =
          row.flat_id ||
          `e:${e.location_id ?? ""}|${norm(row.house_no || row.bp_no || row.meter_no)}`;
        let line = flatMap.get(key);
        if (!line) {
          line = {
            key,
            flatLabel: row.house_no || flat?.flat_number || "Flat",
            bpNo: row.bp_no || flat?.bp_number || "",
            meterNo: row.meter_no || rec?.meter_reading || "",
            make: row.meter_make || rec?.meter_make || "",
            side: row.meter_side || rec?.meter_side || "",
            giM: 0,
            mlcM: 0,
            claimedItems: [],
            claimedSet: new Set<string>(),
          };
          flatMap.set(key, line);
        }
        if (!line.bpNo && (row.bp_no || flat?.bp_number)) line.bpNo = row.bp_no || flat?.bp_number || "";
        if (!line.meterNo && (row.meter_no || rec?.meter_reading))
          line.meterNo = row.meter_no || rec?.meter_reading || "";
        if (!line.make && (row.meter_make || rec?.meter_make))
          line.make = row.meter_make || rec?.meter_make || "";
        if (!line.side && (row.meter_side || rec?.meter_side))
          line.side = row.meter_side || rec?.meter_side || "";
        if (item) {
          if (item.code.startsWith("13.2")) line.giM += num(row.qty);
          if (item.code === "16") line.mlcM += num(row.qty);
          line.claimedSet.add(item.code);
        }
      }
    }

    const flatsOut: SiteFlatLine[] = [...flatMap.values()]
      .map((f) => ({
        key: f.key,
        flatLabel: f.flatLabel,
        bpNo: f.bpNo,
        meterNo: f.meterNo,
        make: f.make,
        side: f.side,
        giM: f.giM,
        mlcM: f.mlcM,
        claimedItems: [...f.claimedSet].sort((a, b) =>
          (itemByCode.get(a)?.sort_order ?? 0) - (itemByCode.get(b)?.sort_order ?? 0),
        ),
      }))
      .sort((a, b) => a.flatLabel.localeCompare(b.flatLabel, undefined, { numeric: true }));

    groups.push({
      key: siteKey,
      siteName,
      amount,
      flatCount: flatsOut.length,
      items: itemsOut,
      flats: flatsOut,
      entries: entryLines.sort(
        (a, b) =>
          (a.date ?? "").localeCompare(b.date ?? "") ||
          a.itemCode.localeCompare(b.itemCode),
      ),
    });
  }
  return groups.sort((a, b) => a.siteName.localeCompare(b.siteName));
}
