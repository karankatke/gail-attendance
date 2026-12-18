import type {
  BillingBill,
  BillingClaimLine,
  BillingContract,
  BillingLocation,
  BillingOpeningRow,
  BillingSiteAlias,
  BillingWorkEntry,
} from "./billing";
import type { MeterRecord, SiteFlat } from "./types";

export interface SahajFlatRow {
  key: string;
  locationId: string | null;
  siteName: string;
  siteFlatId: string | null;
  bpNumber: string;
  flatNumber: string;
  consumerName: string;
  meterNumber: string;
  meterMake: string;
  meterSide: string;
  meterPhotoPath: string | null;
  formPhotoPath: string | null;
}

export interface SahajTrackerRow {
  id: string;
  contract_key: string;
  location_id: string;
  site_flat_id: string | null;
  bp_number: string | null;
  flat_number: string | null;
  consumer_name: string | null;
  meter_number: string | null;
  meter_details_done: boolean;
  meter_photo_uploaded: boolean;
  gi_ready: boolean;
  rfc_mail_sent: boolean;
  rfc_approved: boolean;
  gail_form_uploaded: boolean;
  notes: string | null;
  updated_by: string | null;
  updated_at: string;
  created_at: string;
}

export interface SahajAssignment {
  bp_number: string;
  consumer_name: string | null;
  mobile_masked: string | null;
  address: string | null;
  source_file: string | null;
  as_of_label: string | null;
  imported_at: string;
}

const norm = (v: string | null | undefined) => (v ?? "").trim().toLowerCase();
const normFlat = (v: string | null | undefined) =>
  (v ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/**
 * Resolve the flats belonging to a bill.
 * - RA-01 baseline: residential flats from the printed opening measurement rows.
 * - RA-02+: flats from the bill's work-entry detail rows (via its claim lines).
 */
export function resolveBillFlats(args: {
  contract: BillingContract;
  bill: BillingBill;
  claimLines: BillingClaimLine[];
  entries: BillingWorkEntry[];
  locations: BillingLocation[];
  siteAliases: BillingSiteAlias[];
  flats: SiteFlat[];
  records: MeterRecord[];
  openingRows: BillingOpeningRow[];
}): SahajFlatRow[] {
  const {
    contract,
    bill,
    claimLines,
    entries,
    locations,
    siteAliases,
    flats,
    records,
    openingRows,
  } = args;

  const locName = new Map(locations.map((l) => [l.id, l.name]));
  const aliasToLoc = new Map(
    siteAliases
      .filter((a) => a.contract_key === contract.key)
      .map((a) => [norm(a.alias), a.location_id]),
  );
  const locByName = new Map(locations.map((l) => [norm(l.name), l.id]));
  const flatById = new Map(flats.map((f) => [f.id, f]));
  const recByFlat = new Map(records.map((r) => [r.site_flat_id, r]));
  const flatByLocNo = new Map<string, SiteFlat>();
  const flatByLocBp = new Map<string, SiteFlat>();
  for (const f of flats) {
    if (!f.active) continue;
    if (f.flat_number) flatByLocNo.set(`${f.location_id}|${normFlat(f.flat_number)}`, f);
    if (f.bp_number) {
      const k = `${f.location_id}|${norm(f.bp_number)}`;
      if (!flatByLocBp.has(k)) flatByLocBp.set(k, f);
    }
  }

  const baselineBpFor = (locationId: string | null, flatNumber: string): string => {
    if (!locationId) return "";
    const loc = locName.get(locationId) ?? "";
    for (const r of openingRows) {
      if (r.contract_key !== contract.key || !r.house_no || !r.bp_no) continue;
      if (normFlat(r.house_no) !== normFlat(flatNumber)) continue;
      const rid = aliasToLoc.get(norm(r.site_alias)) ?? locByName.get(norm(r.site_alias));
      if (rid === locationId) return r.bp_no;
      if (norm(r.site_alias) === norm(loc)) return r.bp_no;
    }
    return "";
  };

  const makeRow = (opts: {
    key: string;
    locationId: string | null;
    flat: SiteFlat | undefined;
    bpNumber: string;
    flatNumber: string;
    meterNumber: string;
    rec: MeterRecord | undefined;
  }): SahajFlatRow => ({
    key: opts.key,
    locationId: opts.locationId,
    siteName: opts.locationId ? locName.get(opts.locationId) ?? "" : "",
    siteFlatId: opts.flat?.id ?? null,
    bpNumber: opts.bpNumber || "",
    flatNumber: opts.flatNumber || "",
    consumerName: opts.flat?.consumer_name ?? "",
    meterNumber: opts.meterNumber || "",
    meterMake: opts.rec?.meter_make ?? "",
    meterSide: opts.rec?.meter_side ?? "",
    meterPhotoPath: opts.rec?.meter_photo_path ?? null,
    formPhotoPath: opts.rec?.form_photo_path ?? null,
  });

  let rows: SahajFlatRow[] = [];
  if (bill.ra_seq === 1) {
    const groups = new Map<
      string,
      { siteAlias: string; houseNo: string; bpNo: string; meterNo: string }
    >();
    for (const r of openingRows) {
      if (r.contract_key !== contract.key) continue;
      if (!r.house_no || !r.bp_no) continue;
      const key = `${norm(r.site_alias)}|${normFlat(r.house_no)}`;
      const cur = groups.get(key) ?? {
        siteAlias: r.site_alias ?? "",
        houseNo: r.house_no,
        bpNo: "",
        meterNo: "",
      };
      if (!cur.bpNo && r.bp_no) cur.bpNo = r.bp_no;
      if (!cur.meterNo && r.meter_no) cur.meterNo = r.meter_no;
      groups.set(key, cur);
    }
    for (const [key, g] of groups) {
      const locId =
        aliasToLoc.get(norm(g.siteAlias)) ??
        locByName.get(norm(g.siteAlias)) ??
        (g.siteAlias.toLowerCase().includes("century")
          ? locations.find((l) => l.name.toLowerCase().includes("century"))?.id ?? null
          : null);
      const flat =
        (locId ? flatByLocNo.get(`${locId}|${normFlat(g.houseNo)}`) : undefined) ??
        (locId ? flatByLocBp.get(`${locId}|${norm(g.bpNo)}`) : undefined);
      const rec = flat ? recByFlat.get(flat.id) : undefined;
      rows.push(
        makeRow({
          key: flat?.id ?? key,
          locationId: locId,
          flat,
          bpNumber: g.bpNo || flat?.bp_number || "",
          flatNumber: flat?.flat_number || g.houseNo,
          meterNumber: g.meterNo || rec?.meter_reading || "",
          rec,
        }),
      );
    }
  } else {
    const billClaims = claimLines.filter((c) => c.bill_id === bill.id);
    const entryById = new Map(entries.map((e) => [e.id, e]));
    const map = new Map<string, SahajFlatRow>();
    for (const c of billClaims) {
      const e = entryById.get(c.entry_id);
      const detailRows = e?.details?.rows ?? [];
      if (!e || detailRows.length === 0) continue;
      for (const dr of detailRows) {
        let flat = dr.flat_id ? flatById.get(dr.flat_id) : undefined;
        const locId = flat?.location_id ?? e.location_id ?? null;
        if (!flat && locId) {
          flat =
            flatByLocNo.get(`${locId}|${normFlat(dr.house_no)}`) ??
            flatByLocBp.get(`${locId}|${norm(dr.bp_no)}`);
        }
        const effectiveLoc = flat?.location_id ?? locId;
        const key =
          flat?.id ?? `${effectiveLoc ?? "x"}|${normFlat(dr.house_no)}|${norm(dr.bp_no)}`;
        if (map.has(key)) continue;
        const rec = flat ? recByFlat.get(flat.id) : undefined;
        const bp =
          flat?.bp_number ||
          dr.bp_no ||
          baselineBpFor(effectiveLoc, flat?.flat_number ?? dr.house_no ?? "");
        map.set(
          key,
          makeRow({
            key,
            locationId: effectiveLoc,
            flat,
            bpNumber: bp,
            flatNumber: flat?.flat_number || dr.house_no || "",
            meterNumber: dr.meter_no || rec?.meter_reading || "",
            rec,
          }),
        );
      }
    }
    rows = [...map.values()];
  }

  return rows.sort(
    (a, b) =>
      a.siteName.localeCompare(b.siteName) ||
      a.flatNumber.localeCompare(b.flatNumber, undefined, { numeric: true }),
  );
}

export function trackerKey(locationId: string | null, flatNumber: string): string {
  return `${locationId ?? ""}|${normFlat(flatNumber)}`;
}
