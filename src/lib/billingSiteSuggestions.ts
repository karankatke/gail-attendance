import { createWorkEntryWithClaims } from "./billingDb";
import {
  eligibleFlatsForItem,
  num,
  type BillingItem,
  type BillingOpeningRow,
  type BillingStage,
  type BillingWorkEntry,
  type EligibleFlat,
} from "./billing";
import type { MeterRecord, SiteFlat } from "./types";

/** LMC kit + conversion item codes shown in the site work review. Connection type filters which apply. */
export const LMC_SITE_KIT_CODES = [
  "17",
  "18.a",
  "19.a",
  "20",
  "27",
  "16",
  "13.2.a",
  "26",
  "23",
  "24",
  "19.c",
  "13.2.c",
];

export interface SiteWorkSuggestion {
  item: BillingItem;
  stages: BillingStage[];
  eligible: EligibleFlat[];
  qty: number;
  workDate: string;
}

function todayISO(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

/**
 * Ready work for one site from app records. These are only suggestions — nothing is
 * added to a bill until the owner confirms it with `addSiteSuggestion`.
 */
export function suggestionsForSite(args: {
  contractKey: string;
  locationId: string;
  locationName: string;
  alias: string;
  items: BillingItem[];
  stages: BillingStage[];
  flats: SiteFlat[];
  records: MeterRecord[];
  openingRows: BillingOpeningRow[];
  entries: BillingWorkEntry[];
}): SiteWorkSuggestion[] {
  const {
    contractKey,
    locationId,
    locationName,
    alias,
    items,
    stages,
    flats,
    records,
    openingRows,
    entries,
  } = args;
  if (contractKey !== "amar_katke_lmc") return [];
  const contractItems = items.filter((i) => i.contract_key === contractKey && i.active !== false);
  const contractStages = stages.filter((s) => s.contract_key === contractKey && s.active !== false);
  const out: SiteWorkSuggestion[] = [];

  for (const code of LMC_SITE_KIT_CODES) {
    const item = contractItems.find((i) => i.code === code);
    if (!item || !item.flat_source) continue;
    const stagesToClaim = contractStages
      .filter((s) => s.item_id === item.id && !s.is_retention)
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    if (stagesToClaim.length === 0) continue;

    const eligible = eligibleFlatsForItem({
      contractKey,
      item,
      locationId,
      locationName,
      alias,
      flats,
      records,
      openingRows,
      entries,
    });
    if (eligible.length === 0) continue;
    const qty = eligible.reduce((sum, e) => sum + num(e.qty), 0);
    if (!(qty > 0)) continue;
    const dates = eligible
      .map((e) => e.detail.date)
      .filter((d): d is string => !!d)
      .sort();
    out.push({
      item,
      stages: stagesToClaim,
      eligible,
      qty,
      workDate: dates.length > 0 ? dates[dates.length - 1] : todayISO(),
    });
  }
  return out;
}

/** Owner confirmed one suggestion: add the batch + all non-retention stages to the open draft. */
export async function addSiteSuggestion(args: {
  contractKey: string;
  billId: string;
  locationId: string;
  profileId: string;
  suggestion: SiteWorkSuggestion;
}): Promise<void> {
  const { contractKey, billId, locationId, profileId, suggestion } = args;
  await createWorkEntryWithClaims({
    contract_key: contractKey,
    bill_id: billId,
    location_id: locationId,
    item: suggestion.item,
    work_date: suggestion.workDate,
    qty: suggestion.qty,
    inspection_report_no: null,
    remarks: "Added from app records",
    source: "flat",
    details: { rows: suggestion.eligible.map((e) => e.detail) },
    profileId,
    stages: suggestion.stages,
  });
}

/** Owner picked specific flats for each item in the site work review. Nothing is added without this. */
export async function addSelectedSiteWork(args: {
  contractKey: string;
  billId: string;
  locationId: string;
  profileId: string;
  groups: { suggestion: SiteWorkSuggestion; flats: EligibleFlat[] }[];
}): Promise<number> {
  const { contractKey, billId, locationId, profileId, groups } = args;
  let added = 0;
  for (const { suggestion, flats } of groups) {
    if (flats.length === 0) continue;
    const qty = flats.reduce((sum, e) => sum + num(e.qty), 0);
    if (!(qty > 0)) continue;
    const dates = flats
      .map((e) => e.detail.date)
      .filter((d): d is string => !!d)
      .sort();
    const workDate =
      dates.length > 0 ? dates[dates.length - 1] : suggestion.workDate || todayISO();
    await createWorkEntryWithClaims({
      contract_key: contractKey,
      bill_id: billId,
      location_id: locationId,
      item: suggestion.item,
      work_date: workDate,
      qty,
      inspection_report_no: null,
      remarks: "Added from site work review",
      source: "flat",
      details: { rows: flats.map((e) => e.detail) },
      profileId,
      stages: suggestion.stages,
    });
    added += 1;
  }
  return added;
}
