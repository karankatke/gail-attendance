import { useEffect, useMemo, useState } from "react";
import { Card, Empty, Field, Spinner, inputClass } from "../components/ui";
import { PendingFix } from "../components/PendingFix";
import { useTable } from "../hooks/useTable";
import { useAuth } from "../context/AuthContext";
import {
  connectionBadge,
  connectionLabel,
  effectiveConnectionType,
} from "../lib/connection";
import { flatSort, isRecordComplete, meterProgress } from "../lib/meters";
import {
  flatPendingItems,
  workState,
  workStateBadge,
  workStateCounts,
  workStateLabel,
} from "../lib/work";
import type { ConnectionType, MeterRecord, Profile, SiteFlat, WorkLocation } from "../lib/types";

type PendingRow = { flat: SiteFlat; record: MeterRecord };

function ageLabel(iso: string | null): { text: string; stale: boolean } {
  if (!iso) return { text: "", stale: false };
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return { text: "", stale: false };
  const days = Math.floor((Date.now() - then) / 86_400_000);
  if (days <= 0) return { text: "Updated today", stale: false };
  if (days === 1) return { text: "Updated yesterday", stale: false };
  return { text: `Updated ${days} days ago`, stale: days >= 7 };
}

export function PendingPage() {
  const { profile } = useAuth();
  const { rows: locations, loading: locLoading } = useTable<WorkLocation>("locations", {
    orderColumn: "name",
  });
  const { rows: flats, loading: flatsLoading } = useTable<SiteFlat>("site_flats");
  const { rows: records, loading: recLoading, refetch } = useTable<MeterRecord>("meter_records");
  const { rows: profiles } = useTable<Profile>("profiles", { orderColumn: "display_name" });

  const [siteId, setSiteId] = useState("");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<PendingRow | null>(null);

  const profileNames = useMemo(
    () => new Map(profiles.map((p) => [p.id, p.display_name])),
    [profiles],
  );

  const recordByFlat = useMemo(() => {
    const m = new Map<string, MeterRecord>();
    for (const r of records) m.set(r.site_flat_id, r);
    return m;
  }, [records]);

  const activeFlats = useMemo(() => flats.filter((f) => f.active), [flats]);

  // Only flats a supervisor actually started in the app. Imported colour-coded
  // sheets (Arvind Sporcia and friends) are a separate workflow and stay there.
  const pendingRows = useMemo<PendingRow[]>(() => {
    const out: PendingRow[] = [];
    for (const flat of activeFlats) {
      const record = recordByFlat.get(flat.id);
      if (!record) continue;
      if (record.sheet_status) continue;
      // Drop a flat only when both the paperwork and the physical work are done.
      if (
        isRecordComplete(record, flat.work_scope) &&
        workState(flat.work_scope, record) === "done"
      ) {
        continue;
      }
      out.push({ flat, record });
    }
    return out.sort((a, b) => flatSort(a.flat, b.flat));
  }, [activeFlats, recordByFlat]);

  const pendingBySite = useMemo(() => {
    const m = new Map<string, number>();
    for (const row of pendingRows) {
      m.set(row.flat.location_id, (m.get(row.flat.location_id) ?? 0) + 1);
    }
    return m;
  }, [pendingRows]);

  const startedBySite = useMemo(() => {
    const m = new Map<string, number>();
    for (const flat of activeFlats) {
      if (recordByFlat.has(flat.id)) {
        m.set(flat.location_id, (m.get(flat.location_id) ?? 0) + 1);
      }
    }
    return m;
  }, [activeFlats, recordByFlat]);

  const sheetBySite = useMemo(() => {
    const m = new Map<string, number>();
    for (const flat of activeFlats) {
      const record = recordByFlat.get(flat.id);
      if (record?.sheet_status) {
        m.set(flat.location_id, (m.get(flat.location_id) ?? 0) + 1);
      }
    }
    return m;
  }, [activeFlats, recordByFlat]);

  const sites = useMemo(() => locations.filter((l) => l.active), [locations]);

  const flatsBySite = useMemo(() => {
    const m = new Map<string, number>();
    for (const flat of activeFlats) {
      m.set(flat.location_id, (m.get(flat.location_id) ?? 0) + 1);
    }
    return m;
  }, [activeFlats]);

  useEffect(() => {
    if (locLoading || recLoading || flatsLoading) return;
    if (sites.length === 0) return;
    if (siteId && sites.some((s) => s.id === siteId)) return;
    const withPending = [...sites]
      .filter((s) => (pendingBySite.get(s.id) ?? 0) > 0)
      .sort(
        (a, b) =>
          (pendingBySite.get(b.id) ?? 0) - (pendingBySite.get(a.id) ?? 0) ||
          a.name.localeCompare(b.name),
      );
    setSiteId(withPending[0]?.id ?? sites[0].id);
  }, [siteId, sites, pendingBySite, locLoading, recLoading, flatsLoading]);

  const site = sites.find((s) => s.id === siteId) ?? null;
  const siteName = site?.name ?? "Site";

  const rows = useMemo(() => {
    if (!siteId) return [];
    return pendingRows.filter((r) => r.flat.location_id === siteId);
  }, [pendingRows, siteId]);

  const search = query.trim().toLowerCase();
  const visible = search
    ? rows.filter(
        (r) =>
          r.flat.flat_number.toLowerCase().includes(search) ||
          (r.flat.consumer_name ?? "").toLowerCase().includes(search) ||
          (r.flat.bp_number ?? "").toLowerCase().includes(search) ||
          (r.flat.tower ?? "").toLowerCase().includes(search),
      )
    : rows;

  const missingTally = useMemo(() => {
    const m = new Map<string, number>();
    for (const row of rows) {
      for (const label of flatPendingItems(row.flat.work_scope, row.record)) {
        m.set(label, (m.get(label) ?? 0) + 1);
      }
    }
    return [...m.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [rows]);

  const workCounts = useMemo(() => workStateCounts(rows), [rows]);

  const siteFlats = siteId ? flatsBySite.get(siteId) ?? 0 : 0;
  const notStarted = Math.max(0, siteFlats - (startedBySite.get(siteId) ?? 0));
  const sheetCount = sheetBySite.get(siteId) ?? 0;

  if (locLoading || flatsLoading || recLoading) return <Spinner />;

  if (sites.length === 0) {
    return <Empty title="No active sites" hint="Add a site under Sites to start recording meters." />;
  }

  return (
    <div className="space-y-3">
      <div>
        <Card className="p-3">
          <Field label="Site" hint="Sites with pending work are marked with a count.">
            <select
              value={siteId}
              onChange={(e) => {
                setSiteId(e.target.value);
                setQuery("");
              }}
              className={inputClass}
            >
              {sites.map((l) => {
                const count = pendingBySite.get(l.id) ?? 0;
                return (
                  <option key={l.id} value={l.id}>
                    {l.name}
                    {count > 0 ? ` (${count} pending)` : ""}
                  </option>
                );
              })}
            </select>
          </Field>
        </Card>
      </div>

      {rows.length === 0 ? (
        <Empty
          title={sheetCount > 0 ? "Imported sheet site" : "Nothing pending here"}
          hint={
            sheetCount > 0
              ? "This site is tracked on the imported sheet — open Meter to view its flats."
              : notStarted > 0
                ? `${notStarted} flat${notStarted === 1 ? " is" : "s are"} not started. Start them from the Meter tab.`
                : "Every started flat at this site is complete."
          }
        />
      ) : (
        <>
          <Card className="space-y-2.5 p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-brand-700">
                  To revisit
                </p>
                <div className="flex min-w-0 items-center gap-2">
                  <p className="truncate font-semibold text-slate-900">{siteName}</p>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${connectionBadge(
                      site?.connection_type,
                    )}`}
                  >
                    {connectionLabel(site?.connection_type)}
                  </span>
                </div>
              </div>
              <div className="shrink-0 text-right">
                <p className="text-2xl font-bold text-amber-700">{rows.length}</p>
                <p className="text-[10px] text-slate-400">
                  {rows.length === 1 ? "flat pending" : "flats pending"}
                </p>
              </div>
            </div>

            {missingTally.length > 0 ? (
              <div className="flex flex-wrap gap-1">
                {missingTally.slice(0, 6).map(([label, count]) => (
                  <span
                    key={label}
                    className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-800"
                  >
                    {label} × {count}
                  </span>
                ))}
                {missingTally.length > 6 ? (
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                    +{missingTally.length - 6} more
                  </span>
                ) : null}
              </div>
            ) : null}

            <p className="text-[11px] text-slate-400">
              {startedBySite.get(siteId) ?? 0} started · {notStarted} not started ·{" "}
              {siteFlats} flats
            </p>
            <p className="text-[11px] text-slate-500">
              {workCounts.meter_pending} meter + piping · {workCounts.conversion_pending}{" "}
              conversion left · {workCounts.conversion_only_pending} conversion only
            </p>
          </Card>

          {rows.length >= 8 ? (
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className={inputClass}
              placeholder="Search flat, name, BP or tower"
              inputMode="search"
            />
          ) : null}

          {visible.length === 0 ? (
            <Empty title="No match" hint="Try a different flat number, name or BP." />
          ) : (
            <div className="space-y-2">
              {visible.map((row) => (
                <PendingCard
                  key={row.flat.id}
                  row={row}
                  siteType={site?.connection_type ?? "domestic"}
                  profileNames={profileNames}
                  onOpen={() => setEditing(row)}
                />
              ))}
            </div>
          )}
        </>
      )}

      {editing && profile ? (
        <PendingFix
          key={editing.flat.id}
          siteName={siteName}
          flat={editing.flat}
          record={editing.record}
          profileId={profile.id}
          onClose={async () => {
            setEditing(null);
            await refetch();
          }}
          onSaved={async () => {
            setEditing(null);
            await refetch();
          }}
        />
      ) : null}
    </div>
  );
}

function PendingCard({
  row,
  siteType,
  profileNames,
  onOpen,
}: {
  row: PendingRow;
  siteType: ConnectionType;
  profileNames: Map<string, string>;
  onOpen: () => void;
}) {
  const pendingItems = flatPendingItems(row.flat.work_scope, row.record);
  const progress = meterProgress(row.record, row.flat.work_scope);
  const age = ageLabel(row.record.updated_at);
  const workLabel = workStateLabel(row.flat.work_scope, row.record);
  const workBadge = workStateBadge(row.flat.work_scope, row.record);
  const byId = row.record.updated_by_profile_id ?? row.record.created_by_profile_id;
  const by = byId ? profileNames.get(byId) : null;
  const type = effectiveConnectionType(siteType, row.flat.connection_type);
  const showType = type !== "domestic" || !!row.flat.connection_type;

  return (
    <Card className="overflow-hidden border-l-4 border-amber-400">
      <button onClick={onOpen} className="w-full p-3 text-left active:bg-slate-50">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-base font-bold text-slate-900">{row.flat.flat_number}</p>
            <p className="truncate text-sm text-slate-600">{row.flat.consumer_name ?? "—"}</p>
            <p className="text-xs text-slate-400">
              BP {row.flat.bp_number ?? "—"}
              {row.flat.tower ? ` · ${row.flat.tower}` : ""}
            </p>
            <div className="mt-1 flex flex-wrap gap-1">
              {showType ? (
                <span
                  className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${connectionBadge(
                    type,
                  )}`}
                >
                  {connectionLabel(type)}
                </span>
              ) : null}
              <span
                className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${workBadge}`}
              >
                {workLabel}
              </span>
            </div>
          </div>
          <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-700">
            {progress.done}/{progress.total}
          </span>
        </div>

        <div className="mt-2 flex flex-wrap gap-1">
          {pendingItems.map((m) => (
            <span
              key={m}
              className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800"
            >
              {m}
            </span>
          ))}
        </div>

        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
          <div
            className="h-full rounded-full bg-amber-500 transition-all"
            style={{ width: `${progress.pct}%` }}
          />
        </div>

        <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px]">
          <span className={age.stale ? "font-semibold text-rose-600" : "text-slate-400"}>
            {age.text}
            {by ? ` · ${by}` : ""}
          </span>
          <span className="font-semibold text-brand-700">Complete →</span>
        </div>
      </button>
    </Card>
  );
}
