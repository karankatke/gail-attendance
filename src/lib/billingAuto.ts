import { createWorkEntryWithClaims } from "./billingDb";
import {
  eligibleFlatsForItem,
  num,
  type BillingAutoExclusion,
  type BillingItem,
  type BillingOpeningRow,
  type BillingSiteAlias,
  type BillingStage,
  type BillingWorkEntry,
} from "./billing";
import type { MeterRecord, SiteFlat, WorkLocation } from "./types";

/**
 * Domestic full-LMC kit auto-added from a flat's meter/piping sign-off:
 * meter, regulator, isolation valve, appliance valve, handover, MLC length and GI length.
 * Conversion (26) is added separately from the flat's conversion sign-off; conversion-only
 * flats get only item 26 because the kit items require meter sign-off.
 */
export const LMC_AUTO_KIT_CODES = [
  "17",
  "18.a",
  "19.a",
  "20",
  "27",
  "16",
  "13.2.a",
  "26",
];

function todayISO(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

/**
 * Adds eligible new work into the current open draft from app records.
 * Already-claimed flats (baseline, earlier bills, current draft) are skipped by
 * `eligibleFlatsForItem`; owner removals are skipped via `billing_auto_exclusions`.
 * Returns the number of work batches (site × item) created.
 */
export async function runBillingAutoSync(args: {
  contractKey: string;
  billId: string;
  profileId: string;
  items: BillingItem[];
  stages: BillingStage[];
  locations: WorkLocation[];
  aliases: BillingSiteAlias[];
  flats: SiteFlat[];
  records: MeterRecord[];
  openingRows: BillingOpeningRow[];
  entries: BillingWorkEntry[];
  exclusions: BillingAutoExclusion[];
}): Promise<number> {
  const {
    contractKey,
    billId,
    profileId,
    items,
    stages,
    locations,
    aliases,
    flats,
    records,
    openingRows,
    entries,
    exclusions,
  } = args;

  // Auto-sync is currently defined for the LMC domestic kit.
  if (contractKey !== "amar_katke_lmc") return 0;

  const contractItems = items.filter((i) => i.contract_key === contractKey && i.active !== false);
  const contractStages = stages.filter((s) => s.contract_key === contractKey && s.active !== false);
  const excluded = new Set(
    exclusions.filter((e) => e.bill_id === billId).map((e) => `${e.item_id}|${e.flat_id}`),
  );
  const activeLocations = locations.filter((l) => l.active);
  let added = 0;

  for (const code of LMC_AUTO_KIT_CODES) {
    const item = contractItems.find((i) => i.code === code);
    if (!item || !item.flat_source) continue;
    const stagesToClaim = contractStages
      .filter((s) => s.item_id === item.id && !s.is_retention)
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    if (stagesToClaim.length === 0) continue;

    for (const loc of activeLocations) {
      const alias =
        aliases.find((a) => a.contract_key === contractKey && a.location_id === loc.id)?.alias ??
        loc.name;
      const eligible = eligibleFlatsForItem({
        contractKey,
        item,
        locationId: loc.id,
        locationName: loc.name,
        alias,
        flats,
        records,
        openingRows,
        entries,
      }).filter((e) => !excluded.has(`${item.id}|${e.flat.id}`));
      if (eligible.length === 0) continue;

      const qty = eligible.reduce((sum, e) => sum + num(e.qty), 0);
      if (!(qty > 0)) continue;

      const dates = eligible
        .map((e) => e.detail.date)
        .filter((d): d is string => !!d)
        .sort();
      const workDate = dates.length > 0 ? dates[dates.length - 1] : todayISO();

      await createWorkEntryWithClaims({
        contract_key: contractKey,
        bill_id: billId,
        location_id: loc.id,
        item,
        work_date: workDate,
        qty,
        inspection_report_no: null,
        remarks: "Auto-added from app records",
        source: "auto",
        details: { rows: eligible.map((e) => e.detail) },
        profileId,
        stages: stagesToClaim,
      });
      added++;
    }
  }

  return added;
}
