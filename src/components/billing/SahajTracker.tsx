import { useMemo, useRef, useState } from "react";
import { Button, Card, inputClass } from "../ui";
import {
  importSahajAssignments,
  saveSahajTracker,
} from "../../lib/billingSahaj";
import {
  resolveBillFlats,
  trackerKey,
  type SahajAssignment,
  type SahajTrackerRow,
} from "../../lib/sahajFlats";
import type {
  BillingBill,
  BillingClaimLine,
  BillingContract,
  BillingLocation,
  BillingOpeningRow,
  BillingSiteAlias,
  BillingWorkEntry,
} from "../../lib/billing";
import type { MeterRecord, SiteFlat } from "../../lib/types";

type StepKey =
  | "meter_details_done"
  | "meter_photo_uploaded"
  | "gi_ready"
  | "rfc_mail_sent"
  | "rfc_approved"
  | "gail_form_uploaded";

const STEPS: { key: StepKey; label: string }[] = [
  { key: "meter_details_done", label: "Meter details" },
  { key: "meter_photo_uploaded", label: "Meter photo" },
  { key: "gi_ready", label: "GI ready" },
  { key: "rfc_mail_sent", label: "RFC mail" },
  { key: "rfc_approved", label: "RFC approved" },
  { key: "gail_form_uploaded", label: "JMR uploaded" },
];

type Filter = "all" | "pending_bp" | "in_progress" | "completed";

export function SahajTracker({
  contract,
  bills,
  claimLines,
  entries,
  locations,
  siteAliases,
  flats,
  records,
  openingRows,
  assignments,
  tracker,
  profileId,
  onRefresh,
  onBack,
}: {
  contract: BillingContract;
  bills: BillingBill[];
  claimLines: BillingClaimLine[];
  entries: BillingWorkEntry[];
  locations: BillingLocation[];
  siteAliases: BillingSiteAlias[];
  flats: SiteFlat[];
  records: MeterRecord[];
  openingRows: BillingOpeningRow[];
  assignments: SahajAssignment[];
  tracker: SahajTrackerRow[];
  profileId: string;
  onRefresh: () => Promise<void> | void;
  onBack: () => void;
}) {
  const sortedBills = useMemo(
    () => [...bills].sort((a, b) => a.ra_seq - b.ra_seq),
    [bills],
  );
  const [billId, setBillId] = useState(
    () => sortedBills.find((b) => b.ra_seq === 1)?.id ?? sortedBills[0]?.id ?? "",
  );
  const bill = sortedBills.find((b) => b.id === billId) ?? sortedBills[0] ?? null;
  const [filter, setFilter] = useState<Filter>("all");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const rows = useMemo(() => {
    if (!bill) return [];
    return resolveBillFlats({
      contract,
      bill,
      claimLines,
      entries,
      locations,
      siteAliases,
      flats,
      records,
      openingRows,
    });
  }, [contract, bill, claimLines, entries, locations, siteAliases, flats, records, openingRows]);

  const assignedSet = useMemo(
    () => new Set(assignments.map((a) => String(a.bp_number).trim())),
    [assignments],
  );
  const trackerMap = useMemo(
    () => new Map(tracker.map((t) => [trackerKey(t.location_id, t.flat_number ?? ""), t])),
    [tracker],
  );

  const enriched = useMemo(
    () =>
      rows.map((row) => {
        const t = trackerMap.get(trackerKey(row.locationId, row.flatNumber));
        const assigned = !!row.bpNumber && assignedSet.has(row.bpNumber);
        const complete = !!t?.gail_form_uploaded;
        return { row, t, assigned, complete, pendingBp: !assigned };
      }),
    [rows, trackerMap, assignedSet],
  );

  const counts = useMemo(() => {
    const total = enriched.length;
    const assigned = enriched.filter((e) => e.assigned).length;
    const pendingBp = enriched.filter((e) => e.pendingBp).length;
    const completed = enriched.filter((e) => e.complete).length;
    const photo = enriched.filter((e) => !!e.row.meterPhotoPath).length;
    const jmr = enriched.filter((e) => !!e.row.formPhotoPath).length;
    return { total, assigned, pendingBp, completed, photo, jmr };
  }, [enriched]);

  const filtered = useMemo(() => {
    if (filter === "pending_bp") return enriched.filter((e) => e.pendingBp);
    if (filter === "completed") return enriched.filter((e) => e.complete);
    if (filter === "in_progress") return enriched.filter((e) => e.assigned && !e.complete);
    return enriched;
  }, [enriched, filter]);

  const handleImport = async (file: File | null) => {
    if (!file) return;
    setBusyKey("import");
    setError(null);
    setNotice(null);
    try {
      const res = await importSahajAssignments(file);
      await onRefresh();
      setNotice(
        `Imported ${res.imported} BP numbers from ${file.name}${res.duplicates ? ` (${res.duplicates} duplicate row${res.duplicates === 1 ? "" : "s"} skipped)` : ""}.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not import the Sahaj workbook.");
    } finally {
      setBusyKey(null);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  const toggleStep = async (
    row: (typeof rows)[number],
    existing: SahajTrackerRow | undefined,
    field: StepKey,
  ) => {
    if (!profileId || !row.locationId || busyKey) return;
    const key = `${row.key}:${field}`;
    setBusyKey(key);
    setError(null);
    setNotice(null);
    const next = {
      meter_details_done: existing?.meter_details_done ?? false,
      meter_photo_uploaded: existing?.meter_photo_uploaded ?? false,
      gi_ready: existing?.gi_ready ?? false,
      rfc_mail_sent: existing?.rfc_mail_sent ?? false,
      rfc_approved: existing?.rfc_approved ?? false,
      gail_form_uploaded: existing?.gail_form_uploaded ?? false,
      notes: existing?.notes ?? null,
    };
    next[field] = !next[field];
    try {
      await saveSahajTracker({
        contract_key: contract.key,
        location_id: row.locationId,
        site_flat_id: row.siteFlatId,
        bp_number: row.bpNumber || null,
        flat_number: row.flatNumber,
        consumer_name: row.consumerName || null,
        meter_number: row.meterNumber || null,
        ...next,
        updated_by: profileId,
      });
      await onRefresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the Sahaj status.");
    } finally {
      setBusyKey(null);
    }
  };

  const filterButton = (value: Filter, label: string, count: number) => (
    <button
      key={value}
      type="button"
      onClick={() => setFilter(value)}
      className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
        filter === value
          ? "bg-brand-700 text-white"
          : "bg-white text-slate-600 ring-1 ring-slate-200 active:bg-slate-50"
      }`}
    >
      {label} <span className={filter === value ? "text-white/80" : "text-slate-400"}>{count}</span>
    </button>
  );

  return (
    <div className="space-y-4">
      <button
        onClick={onBack}
        className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-brand-700 shadow-sm ring-1 ring-slate-200 active:bg-brand-50"
      >
        ← Billing
      </button>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xl font-bold text-slate-900">Sahaj tracker</p>
          <p className="mt-0.5 text-xs text-slate-500">
            {contract.name} · BP allotment, meter photos and JMR upload progress
          </p>
        </div>
        <span className="rounded-full bg-slate-100 px-3 py-1 text-[10px] font-bold text-slate-600">
          Owner only
        </span>
      </div>

      <Card className="space-y-4 p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <label className="block">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              RA bill
            </span>
            <select
              className={inputClass}
              value={bill?.id ?? ""}
              onChange={(e) => {
                setBillId(e.target.value);
                setNotice(null);
                setError(null);
              }}
            >
              {sortedBills.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.ra_no}
                  {b.ra_seq === 1 ? " · printed baseline" : ` · ${b.status}`}
                </option>
              ))}
            </select>
          </label>
          <div>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.xls"
              className="hidden"
              onChange={(e) => void handleImport(e.target.files?.[0] ?? null)}
            />
            <Button
              variant="secondary"
              onClick={() => fileRef.current?.click()}
              disabled={busyKey === "import"}
              className="w-full py-2.5 text-xs sm:w-auto"
            >
              {busyKey === "import" ? "Importing…" : "Import Sahaj BP list (.xlsx)"}
            </Button>
          </div>
        </div>
        <p className="text-xs leading-relaxed text-slate-400">
          Import the BP number assignment Excel downloaded from Sahaj. Matching BP numbers are
          marked as assigned automatically. Assignments loaded: {assignments.length}
          {assignments[0]?.as_of_label ? ` · as of ${assignments[0].as_of_label}` : ""}.
        </p>

        {notice ? (
          <p className="rounded-2xl bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800 ring-1 ring-emerald-100">
            {notice}
          </p>
        ) : null}
        {error ? (
          <p className="rounded-2xl bg-red-50 px-4 py-3 text-xs font-medium text-red-700 ring-1 ring-red-100">
            {error}
          </p>
        ) : null}

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <SummaryTile label="Flats in bill" value={String(counts.total)} />
          <SummaryTile label="BP assigned" value={String(counts.assigned)} tone="green" />
          <SummaryTile label="BP pending" value={String(counts.pendingBp)} tone="amber" />
          <SummaryTile label="JMR uploaded" value={String(counts.completed)} tone="violet" />
        </div>
        <div className="grid grid-cols-2 gap-2.5 text-xs">
          <div className="rounded-2xl bg-slate-50 px-3.5 py-2.5 text-slate-600 ring-1 ring-slate-200/60">
            Meter photos in app: <b className="text-slate-800">{counts.photo}</b> / {counts.total}
          </div>
          <div className="rounded-2xl bg-slate-50 px-3.5 py-2.5 text-slate-600 ring-1 ring-slate-200/60">
            JMR scans in app: <b className="text-slate-800">{counts.jmr}</b> / {counts.total}
          </div>
        </div>
      </Card>

      <div className="flex flex-wrap gap-2">
        {filterButton("all", "All", counts.total)}
        {filterButton("pending_bp", "BP pending", counts.pendingBp)}
        {filterButton("in_progress", "In progress", Math.max(0, counts.total - counts.pendingBp - counts.completed))}
        {filterButton("completed", "Completed", counts.completed)}
      </div>

      {!bill ? (
        <Card className="p-4 text-sm text-slate-500">No bills found for this contract.</Card>
      ) : filtered.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="text-sm font-semibold text-slate-600">
            {rows.length === 0
              ? "No flats in this RA bill"
              : filter === "pending_bp"
                ? "All flats in this bill have BP numbers assigned"
                : "Nothing in this filter"}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            {rows.length === 0
              ? "This bill has no flat-based work (or manual site entries only)."
              : "Switch to All to see the full list."}
          </p>
        </Card>
      ) : (
        <div className="space-y-3">
          {filtered.map(({ row, t, complete, pendingBp }) => {
            const locked = busyKey != null;
            return (
              <Card
                key={row.key}
                className={`space-y-3 p-4 ${pendingBp ? "ring-1 ring-amber-200" : ""}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900">
                      {row.flatNumber || "Flat"}{" "}
                      <span className="font-medium text-slate-500">
                        · {row.consumerName || "Consumer name missing"}
                      </span>
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {row.siteName || "Site"} · BP{" "}
                      <b className={row.bpNumber ? "text-slate-700" : "text-amber-700"}>
                        {row.bpNumber || "missing"}
                      </b>{" "}
                      · Meter <b className="text-slate-700">{row.meterNumber || "—"}</b>
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${
                      pendingBp
                        ? "bg-amber-50 text-amber-800"
                        : complete
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-sky-50 text-sky-700"
                    }`}
                  >
                    {pendingBp ? "BP pending" : complete ? "Completed" : "BP assigned"}
                  </span>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  <span
                    className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                      row.meterPhotoPath
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-amber-50 text-amber-800"
                    }`}
                  >
                    {row.meterPhotoPath ? "Meter photo ✓ in app" : "Meter photo missing in app"}
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                      row.formPhotoPath
                        ? "bg-emerald-50 text-emerald-700"
                        : "bg-amber-50 text-amber-800"
                    }`}
                  >
                    {row.formPhotoPath ? "JMR scan ✓ in app" : "JMR scan missing in app"}
                  </span>
                  {row.meterMake || row.meterSide ? (
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-medium text-slate-500">
                      {[row.meterMake, row.meterSide].filter(Boolean).join(" · ")}
                    </span>
                  ) : null}
                </div>

                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {STEPS.map((step) => {
                    const checked = !!t?.[step.key];
                    const saving = busyKey === `${row.key}:${step.key}`;
                    return (
                      <button
                        key={step.key}
                        type="button"
                        disabled={locked || !row.locationId}
                        onClick={() => void toggleStep(row, t, step.key)}
                        className={`flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-semibold transition disabled:opacity-50 ${
                          checked
                            ? "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200"
                            : "bg-slate-50 text-slate-500 ring-1 ring-slate-200 active:bg-slate-100"
                        }`}
                      >
                        <span
                          className={`flex h-4 w-4 items-center justify-center rounded border text-[10px] font-bold ${
                            checked
                              ? "border-emerald-600 bg-emerald-600 text-white"
                              : "border-slate-300 bg-white text-transparent"
                          }`}
                        >
                          ✓
                        </span>
                        {saving ? "Saving…" : step.label}
                      </button>
                    );
                  })}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}

function SummaryTile({
  label,
  value,
  tone = "slate",
}: {
  label: string;
  value: string;
  tone?: "slate" | "green" | "amber" | "violet";
}) {
  const cls =
    tone === "green"
      ? "bg-emerald-50 text-emerald-800 ring-emerald-100"
      : tone === "amber"
        ? "bg-amber-50 text-amber-800 ring-amber-100"
        : tone === "violet"
          ? "bg-violet-50 text-violet-800 ring-violet-100"
          : "bg-slate-50 text-slate-800 ring-slate-200/70";
  return (
    <div className={`rounded-2xl px-3 py-3 ring-1 ${cls}`}>
      <p className="text-[10px] font-semibold uppercase tracking-wide opacity-60">{label}</p>
      <p className="mt-1 text-lg font-bold leading-tight tabular-nums">{value}</p>
    </div>
  );
}
