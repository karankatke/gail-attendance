import { useEffect, useMemo, useState } from "react";
import { Button, Card, Empty, Modal, Spinner } from "../components/ui";
import { useTable } from "../hooks/useTable";
import { useAuth } from "../context/AuthContext";
import { useBackLayer } from "../lib/back";
import { FlatEditForm } from "../components/FlatEditForm";
import { MeterRecordForm } from "../components/MeterRecordForm";
import { IsometricPreview } from "../components/IsometricPreview";
import { MeterHistory } from "../components/MeterHistory";
import { PhotoLightbox } from "../components/PhotoLightbox";
import { DownloadIcon, ShareIcon } from "../components/icons";
import { buildJobCardExcel, buildJobCardPdf, jobCardFileName, shareJobCard } from "../lib/jobcard";
import { giTotal, mlcTotal, normaliseDrawing } from "../lib/isometric";
import {
  connectionBadge,
  connectionLabel,
  effectiveConnectionType,
} from "../lib/connection";
import {
  SheetChecklist,
  SheetStatusSummary,
  sheetStatusBadge,
} from "../components/SheetStatus";
import {
  flatSort,
  formatMeters,
  isRecordComplete,
  meterFieldTotal,
  meterPhotoUrl,
  meterProgress,
  missingMeterFields,
  shareMeterPhoto,
  totalPiping,
} from "../lib/meters";
import {
  flatPendingItems,
  workScopeLabel,
  workStateBadge,
  workStateCounts,
  workStateLabel,
} from "../lib/work";
import {
  buildFormPdf,
  buildMeterPhotoPdf,
  buildSitePdf,
  pdfFileName,
  sharePdf,
  statusPdfFileName,
} from "../lib/pdf";
import type { ConnectionType, MeterFlatRow, MeterRecord, Profile, SiteFlat, WorkLocation } from "../lib/types";

function stamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function siteCompletion(flats: SiteFlat[], recordByFlat: Map<string, MeterRecord>): number {
  if (flats.length === 0) return 0;
  const totalFields = flats.reduce((sum, f) => sum + meterFieldTotal(f.work_scope), 0);
  if (totalFields === 0) return 0;
  const done = flats.reduce(
    (sum, f) => sum + meterProgress(recordByFlat.get(f.id) ?? null, f.work_scope).done,
    0,
  );
  return Math.round((done / totalFields) * 100);
}

function progressTone(pct: number, hasRecord: boolean) {
  if (!hasRecord) {
    return {
      border: "border-slate-200",
      bar: "bg-slate-300",
      badge: "bg-slate-100 text-slate-500",
      text: "text-slate-500",
    };
  }
  if (pct >= 100) {
    return {
      border: "border-emerald-400",
      bar: "bg-emerald-500",
      badge: "bg-emerald-50 text-emerald-700",
      text: "text-emerald-700",
    };
  }
  if (pct >= 80) {
    return {
      border: "border-teal-400",
      bar: "bg-teal-500",
      badge: "bg-teal-50 text-teal-700",
      text: "text-teal-700",
    };
  }
  if (pct >= 50) {
    return {
      border: "border-amber-400",
      bar: "bg-amber-500",
      badge: "bg-amber-50 text-amber-700",
      text: "text-amber-700",
    };
  }
  return {
    border: "border-rose-400",
    bar: "bg-rose-500",
    badge: "bg-rose-50 text-rose-700",
    text: "text-rose-700",
  };
}

export function MetersPage() {
  const { rows: locations } = useTable<WorkLocation>("locations", { orderColumn: "name" });
  const { rows: flats, loading: flatsLoading } = useTable<SiteFlat>("site_flats");
  const { rows: records, loading: recLoading } = useTable<MeterRecord>("meter_records");
  const { rows: profiles } = useTable<Profile>("profiles", { orderColumn: "display_name" });
  const [openSite, setOpenSite] = useState<string | null>(null);

  useBackLayer(!!openSite, () => setOpenSite(null));

  const profileNames = useMemo(
    () => new Map(profiles.map((p) => [p.id, p.display_name])),
    [profiles],
  );

  const recordByFlat = useMemo(() => {
    const m = new Map<string, MeterRecord>();
    for (const r of records) m.set(r.site_flat_id, r);
    return m;
  }, [records]);

  const flatsBySite = useMemo(() => {
    const m = new Map<string, SiteFlat[]>();
    for (const f of flats) {
      if (!f.active) continue;
      const list = m.get(f.location_id) ?? [];
      list.push(f);
      m.set(f.location_id, list);
    }
    return m;
  }, [flats]);

  if (flatsLoading || recLoading) return <Spinner />;

  if (openSite) {
    const loc = locations.find((l) => l.id === openSite);
    const rows: MeterFlatRow[] = (flatsBySite.get(openSite) ?? [])
      .sort(flatSort)
      .map((flat) => ({ flat, record: recordByFlat.get(flat.id) ?? null }));
    return (
      <SiteMeters
        siteName={loc?.name ?? "Site"}
        siteType={loc?.connection_type ?? "domestic"}
        rows={rows}
        profileNames={profileNames}
        onBack={() => setOpenSite(null)}
      />
    );
  }

  const siteIds = locations
    .filter((l) => l.active || flatsBySite.has(l.id))
    .map((l) => l.id)
    .sort((a, b) => {
      const na = locations.find((l) => l.id === a)?.name ?? "";
      const nb = locations.find((l) => l.id === b)?.name ?? "";
      return na.localeCompare(nb);
    });

  if (siteIds.length === 0) {
    return <Empty title="No sites yet" hint="Add a site under Sites to start recording meters." />;
  }

  return (
    <div className="space-y-3">
      {siteIds.map((id) => {
        const loc = locations.find((l) => l.id === id);
        const name = loc?.name ?? "Site";
        const siteFlats = flatsBySite.get(id) ?? [];
        const started = siteFlats.filter((f) => recordByFlat.has(f.id)).length;
        const done = siteFlats.filter((f) =>
          isRecordComplete(recordByFlat.get(f.id) ?? null, f.work_scope),
        ).length;
        const pct = siteCompletion(siteFlats, recordByFlat);
        const tone = progressTone(pct, started > 0);
        return (
          <Card key={id} className={`border-l-4 p-3 ${tone.border}`}>
            <button onClick={() => setOpenSite(id)} className="w-full text-left">
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-2">
                  <p className="truncate font-semibold text-slate-900">{name}</p>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${connectionBadge(
                      loc?.connection_type,
                    )}`}
                  >
                    {connectionLabel(loc?.connection_type)}
                  </span>
                </div>
                <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${tone.badge}`}>
                  {pct}%
                </span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
                <div
                  className={`h-full rounded-full transition-all ${tone.bar}`}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <p className="mt-1.5 text-xs text-slate-400">
                {started} started · {done} complete · {siteFlats.length - started} not started
              </p>
            </button>
          </Card>
        );
      })}
    </div>
  );
}

function SiteMeters({
  siteName,
  siteType,
  rows,
  profileNames,
  onBack,
}: {
  siteName: string;
  siteType: ConnectionType;
  rows: MeterFlatRow[];
  profileNames: Map<string, string>;
  onBack: () => void;
}) {
  const { profile } = useAuth();
  const [busy, setBusy] = useState(false);
  const [towerBusy, setTowerBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<MeterFlatRow | null>(null);
  const [openTower, setOpenTower] = useState<string | null>(null);

  // The imported colour-coded sheet is a different workflow: keep that site's
  // page exactly as it was so the sheet and the app records never get mixed up.
  const legacySite =
    rows.some((r) => r.record?.sheet_status != null) ||
    /arvind\s*sporcia/i.test(siteName);

  const doneRows = rows.filter((r) => isRecordComplete(r.record, r.flat.work_scope)) as {
    flat: SiteFlat;
    record: MeterRecord;
  }[];
  const startedRows = rows.filter((r) => r.record).length;
  const needDetails = rows.length - doneRows.length;
  const drawingCount = rows.filter((r) => r.record?.isometric).length;
  const overallPct = (() => {
    const totalFields = rows.reduce((sum, r) => sum + meterFieldTotal(r.flat.work_scope), 0);
    if (totalFields === 0) return 0;
    const doneFields = rows.reduce(
      (sum, r) => sum + meterProgress(r.record, r.flat.work_scope).done,
      0,
    );
    return Math.round((doneFields / totalFields) * 100);
  })();
  const overallTone = progressTone(overallPct, startedRows > 0);
  const workCounts = workStateCounts(rows);

  const combined = async () => {
    if (rows.length === 0) return;
    setBusy(true);
    setError(null);
    setProgress({ done: 0, total: rows.length });
    try {
      const doc = await buildSitePdf(siteName, rows, (done, total) => setProgress({ done, total }));
      await sharePdf(doc, statusPdfFileName(siteName));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not build the PDF");
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const towerPdf = async (tower: string, list: MeterFlatRow[]) => {
    if (list.length === 0) return;
    setTowerBusy(tower);
    setError(null);
    try {
      const doc = await buildSitePdf(`${siteName} · Tower ${tower}`, list);
      await sharePdf(doc, statusPdfFileName(`${siteName} Tower ${tower}`));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not build the tower PDF");
    } finally {
      setTowerBusy(null);
    }
  };

  const groups = useMemo(() => {
    const m = new Map<string, MeterFlatRow[]>();
    for (const r of rows) {
      const key = r.flat.tower ?? "—";
      const list = m.get(key) ?? [];
      list.push(r);
      m.set(key, list);
    }
    return Array.from(m.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [rows]);

  const towerLabel = (tower: string) =>
    tower && tower !== "—" ? `Tower ${tower}` : "Flats";

  const towerPdfButton = (tower: string, list: MeterFlatRow[]) => {
    if (list.length <= 10) return null;
    return (
      <button
        type="button"
        onClick={() => towerPdf(tower, list)}
        disabled={towerBusy === tower}
        className="inline-flex shrink-0 items-center gap-1 self-center rounded-lg bg-brand-50 px-2.5 py-1 text-[11px] font-semibold text-brand-700 active:bg-brand-100 disabled:opacity-60"
      >
        <DownloadIcon className="h-3 w-3" />
        {towerBusy === tower ? "Building…" : "Tower PDF"}
      </button>
    );
  };

  return (
    <div className="space-y-4">
      <button onClick={onBack} className="text-sm font-semibold text-brand-700">
        ← All sites
      </button>

      <SheetStatusSummary rows={rows} />

      <Card className="space-y-2 p-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-brand-700">
              For GAIL upload
            </p>
            <div className="flex items-center gap-2">
              <p className="font-semibold text-slate-900">{siteName}</p>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${connectionBadge(
                  siteType,
                )}`}
              >
                {connectionLabel(siteType)}
              </span>
            </div>
          </div>
          <div className="text-right">
            {legacySite ? (
              <>
                <p className={`text-xl font-bold ${overallTone.text}`}>{overallPct}%</p>
                <p className="text-[10px] text-slate-400">overall</p>
              </>
            ) : rows.length === 0 ? (
              <p className="text-sm font-bold text-slate-500">No flats</p>
            ) : needDetails === 0 ? (
              <>
                <p className="text-sm font-bold text-emerald-700">All details filled</p>
                <p className="text-[10px] text-slate-400">every flat</p>
              </>
            ) : (
              <>
                <p className={`text-xl font-bold ${overallTone.text}`}>{needDetails}</p>
                <p className="text-[10px] text-slate-400">
                  {needDetails === 1 ? "flat needs details" : "flats need details"}
                </p>
              </>
            )}
          </div>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-slate-100">
          <div
            className={`h-full rounded-full transition-all ${overallTone.bar}`}
            style={{ width: `${overallPct}%` }}
          />
        </div>
        <p className="text-[11px] text-slate-500">
          {startedRows} started · {doneRows.length} complete · {rows.length} flats
        </p>
        <p className="text-[11px] text-slate-500">
          {workCounts.meter_pending} meter + piping · {workCounts.conversion_pending} conversion
          left · {workCounts.conversion_only_pending} conversion only · {workCounts.done} done
        </p>
        <p className="text-[11px] text-slate-500">
          {drawingCount} pipe drawing{drawingCount === 1 ? "" : "s"} · {rows.length - drawingCount} still to draw
        </p>
        <p className="text-[11px] text-slate-500">
          Each flat has its own <b>meter photo PDF</b> — just the photo, full page and under 1 MB —
          and a <b>GAIL form PDF</b>. Both are available as soon as the file exists, without waiting
          for the tower. GI, MLC and total piping stay visible on each flat.
        </p>
      </Card>

      <Card className="space-y-2 p-3">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
          Internal record
        </p>
        <Button onClick={combined} disabled={busy || rows.length === 0} className="w-full">
          <span className="inline-flex items-center justify-center gap-1.5">
            <DownloadIcon />
            {busy
              ? progress
                ? `Building… ${progress.done}/${progress.total}`
                : "Building…"
              : `Download site status PDF (${rows.length} flat${rows.length === 1 ? "" : "s"})`}
          </span>
        </Button>
        <p className="text-[11px] text-slate-400">
          Every flat gets its own page, including flats with no record yet. It prints what is
          missing and the date of the download. The file is named with today&rsquo;s date:{" "}
          <b className="font-medium text-slate-500">{statusPdfFileName(siteName)}</b>.
        </p>
        <p className="text-[11px] text-slate-400">
          Tower PDFs only appear when a tower has more than 10 flats; smaller towers are covered by
          this one site PDF.
        </p>
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
      </Card>

      {rows.length === 0 ? (
        <Empty title="No flats" hint="This site has no flat list yet." />
      ) : legacySite ? (
        <div className="space-y-4">
          {groups.map(([tower, list]) => {
            const completeCount = list.filter((r) =>
              isRecordComplete(r.record, r.flat.work_scope),
            ).length;
            return (
              <div key={tower}>
                <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
                  <p className="text-sm font-medium text-slate-500">Tower {tower}</p>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-slate-400">
                      {completeCount}/{list.length}
                    </span>
                    {towerPdfButton(tower, list)}
                  </div>
                </div>
                <div className="space-y-2">
                  {list.map((r) => (
                    <OwnerRow
                      key={r.flat.id}
                      row={r}
                      siteName={siteName}
                      siteType={siteType}
                      profileNames={profileNames}
                      variant="legacy"
                      onEdit={() => setEditing(r)}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : groups.length <= 1 ? (
        <div className="space-y-4">
          {groups.map(([tower, list]) => {
            const completeCount = list.filter((r) =>
              isRecordComplete(r.record, r.flat.work_scope),
            ).length;
            return (
              <div key={tower}>
                <div className="mb-1.5 flex items-center justify-between gap-2 px-1">
                  <p className="text-sm font-medium text-slate-500">{towerLabel(tower)}</p>
                  <div className="flex items-center gap-2">
                    <span className="text-[11px] text-slate-400">
                      {completeCount}/{list.length}
                    </span>
                    {towerPdfButton(tower, list)}
                  </div>
                </div>
                <div className="space-y-2">
                  {list.map((r) => (
                    <OwnerRow
                      key={r.flat.id}
                      row={r}
                      siteName={siteName}
                      siteType={siteType}
                      profileNames={profileNames}
                      variant="details"
                      onEdit={() => setEditing(r)}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="space-y-2">
          {groups.map(([tower, list]) => {
            const completeCount = list.filter((r) =>
              isRecordComplete(r.record, r.flat.work_scope),
            ).length;
            const expanded = openTower === tower;
            const need = list.length - completeCount;
            return (
              <div
                key={tower}
                className="overflow-hidden rounded-2xl border border-slate-200 bg-white"
              >
                <div className="flex items-stretch gap-1 p-1.5">
                  <button
                    type="button"
                    onClick={() => setOpenTower(expanded ? null : tower)}
                    className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl px-2 py-2 text-left active:bg-slate-50"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-sm font-bold text-brand-700">
                      {tower && tower !== "—" ? tower : "—"}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-slate-900">
                        {towerLabel(tower)}
                      </span>
                      <span className="block text-[11px] leading-tight text-slate-400">
                        {list.length} {list.length === 1 ? "flat" : "flats"} ·{" "}
                        {completeCount} complete · {need} {need === 1 ? "needs" : "need"} details
                      </span>
                    </span>
                    <span
                      className={`shrink-0 text-xs text-slate-400 transition-transform ${
                        expanded ? "rotate-180" : ""
                      }`}
                    >
                      ▾
                    </span>
                  </button>
                  {towerPdfButton(tower, list)}
                </div>
                {expanded ? (
                  <div className="space-y-2 border-t border-slate-100 p-2">
                    {list.map((r) => (
                      <OwnerRow
                        key={r.flat.id}
                        row={r}
                        siteName={siteName}
                        siteType={siteType}
                        profileNames={profileNames}
                        variant="details"
                        onEdit={() => setEditing(r)}
                      />
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      {editing && profile ? (
        <MeterRecordForm
          siteName={siteName}
          flat={editing.flat}
          record={editing.record}
          profileId={profile.id}
          onClose={() => setEditing(null)}
          onSaved={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}

function OwnerRow({
  row,
  siteName,
  siteType,
  profileNames,
  variant,
  onEdit,
}: {
  row: MeterFlatRow;
  siteName: string;
  siteType: ConnectionType;
  profileNames: Map<string, string>;
  variant: "legacy" | "details";
  onEdit: () => void;
}) {
  const [open, setOpen] = useState(false);
  const progress = meterProgress(row.record, row.flat.work_scope);
  const tone = progressTone(progress.pct, !!row.record);
  const sheetBadge = sheetStatusBadge(row.record?.sheet_status);
  const pendingItems = flatPendingItems(row.flat.work_scope, row.record);
  const workLabel = workStateLabel(row.flat.work_scope, row.record);
  const workBadge = workStateBadge(row.flat.work_scope, row.record);
  const meterNo = row.record?.meter_reading?.trim() || "—";
  const type = effectiveConnectionType(siteType, row.flat.connection_type);
  const showType = type !== "domestic" || !!row.flat.connection_type;

  return (
    <Card className={`overflow-hidden border-l-4 ${tone.border}`}>
      <button
        onClick={() => setOpen(true)}
        className="w-full p-3 text-left active:bg-slate-50"
      >
        {variant === "legacy" ? (
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-base font-bold text-slate-900">{row.flat.flat_number}</p>
              <p className="truncate text-sm text-slate-600">
                {row.flat.consumer_name ?? "—"}
              </p>
              <p className="text-xs text-slate-400">BP {row.flat.bp_number ?? "—"}</p>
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
            <div className="shrink-0 text-right">
              <span
                className={`inline-block rounded-full px-2 py-0.5 text-xs font-bold ${tone.badge}`}
              >
                {progress.pct}%
              </span>
              {sheetBadge ? (
                <p className={`mt-1 text-[9px] font-semibold ${sheetBadge.text}`}>
                  {sheetBadge.label}
                </p>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-base font-bold text-slate-900">{row.flat.flat_number}</p>
              <p className="truncate text-sm text-slate-600">
                {row.flat.consumer_name ?? "—"}
              </p>
              <p className="text-xs text-slate-400">
                BP {row.flat.bp_number ?? "—"} · Meter {meterNo}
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
            <div className="w-[44%] shrink-0 text-right">
              {pendingItems.length === 0 ? (
                <p className="text-[11px] font-semibold text-emerald-700">
                  All details filled
                </p>
              ) : !row.record ? (
                <p className="text-[11px] font-semibold text-slate-500">Not started</p>
              ) : (
                <>
                  <p className="text-[9px] font-semibold uppercase tracking-wide text-amber-700">
                    Missing
                  </p>
                  <p className="mt-0.5 text-left text-[10px] font-medium leading-snug text-amber-800">
                    {pendingItems.join(" · ")}
                  </p>
                </>
              )}
            </div>
          </div>
        )}
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
          <div
            className={`h-full rounded-full transition-all ${tone.bar}`}
            style={{ width: `${progress.pct}%` }}
          />
        </div>
      </button>

      {open ? (
        <MeterViewer
          siteName={siteName}
          row={row}
          profileNames={profileNames}
          onClose={() => setOpen(false)}
          onEdit={() => {
            setOpen(false);
            onEdit();
          }}
        />
      ) : null}
    </Card>
  );
}

function MeterViewer({
  siteName,
  row,
  profileNames,
  onClose,
  onEdit,
}: {
  siteName: string;
  row: MeterFlatRow;
  profileNames: Map<string, string>;
  onClose: () => void;
  onEdit: () => void;
}) {
  const rec = row.record;
  const recordedBy = rec?.created_by_profile_id
    ? profileNames.get(rec.created_by_profile_id) ?? "—"
    : null;
  const editedBy =
    rec?.updated_by_profile_id && rec.updated_at !== rec.created_at
      ? profileNames.get(rec.updated_by_profile_id) ?? "—"
      : null;
  const lockedBy = rec?.locked_by_profile_id
    ? profileNames.get(rec.locked_by_profile_id) ?? "—"
    : null;
  const [meter, setMeter] = useState<string | null>(null);
  const [valve, setValve] = useState<string | null>(null);
  const [form, setForm] = useState<string | null>(null);
  const [imagesLoaded, setImagesLoaded] = useState(false);
  const [busy, setBusy] = useState<
    "form" | "meter" | "meter-image" | "jobcard-pdf" | "jobcard-xlsx" | null
  >(null);
  const [zoom, setZoom] = useState<{ url: string; label: string } | null>(null);
  const [editOpen, setEditOpen] = useState(false);

  useBackLayer(!!zoom, () => setZoom(null));

  useEffect(() => {
    let cancelled = false;
    setImagesLoaded(false);
    Promise.all([
      meterPhotoUrl(rec?.meter_photo_path ?? null),
      meterPhotoUrl(rec?.valve_photo_path ?? null),
      meterPhotoUrl(rec?.form_photo_path ?? null),
    ]).then(([m, v, f]) => {
      if (cancelled) return;
      setMeter(m);
      setValve(v);
      setForm(f);
      setImagesLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, [rec?.meter_photo_path, rec?.valve_photo_path, rec?.form_photo_path]);

  const pdf = async (kind: "form" | "meter") => {
    if (!rec) return;
    setBusy(kind);
    try {
      const doc =
        kind === "form"
          ? await buildFormPdf(siteName, row.flat, rec)
          : await buildMeterPhotoPdf(siteName, row.flat, rec);
      await sharePdf(doc, pdfFileName(siteName, row.flat.flat_number, kind));
    } finally {
      setBusy(null);
    }
  };

  const meterImage = async () => {
    if (!rec?.meter_photo_path) return;
    setBusy("meter-image");
    try {
      const slug = siteName.replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "");
      await shareMeterPhoto(rec.meter_photo_path, `${slug}-${row.flat.flat_number}-meter`);
    } finally {
      setBusy(null);
    }
  };

  const jobcard = async (kind: "pdf" | "xlsx") => {
    if (!rec?.isometric) return;
    setBusy(kind === "pdf" ? "jobcard-pdf" : "jobcard-xlsx");
    try {
      if (kind === "pdf") {
        const doc = await buildJobCardPdf(siteName, row.flat, rec);
        await shareJobCard(doc, jobCardFileName(siteName, row.flat.flat_number, "pdf"));
      } else {
        const blob = await buildJobCardExcel(siteName, row.flat, rec);
        await shareJobCard(blob, jobCardFileName(siteName, row.flat.flat_number, "xlsx"));
      }
    } catch (e) {
      window.alert(e instanceof Error ? e.message : "Could not build the job card.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal title={`Flat ${row.flat.flat_number}`} onClose={onClose} wide>
      <div className="space-y-4">
        <div className="rounded-xl bg-slate-50 p-3 text-sm">
          <div className="grid gap-x-5 sm:grid-cols-2">
            <div>
              <InfoRow label="Site" value={siteName} />
              <InfoRow label="Consumer" value={row.flat.consumer_name ?? "—"} />
              <InfoRow label="BP number" value={row.flat.bp_number ?? "—"} />
            </div>
            <div>
              <InfoRow label="Application no." value={row.flat.application_no ?? "—"} />
              <InfoRow
                label="Tower / floor"
                value={`${row.flat.tower ?? "—"} · ${row.flat.floor ?? "—"}`}
              />
              {rec?.sheet_status?.contact ? (
                <InfoRow label="Contact (sheet)" value={rec.sheet_status.contact} />
              ) : null}
            </div>
          </div>
        </div>

        {rec ? (
          <>
            <BigPhotoTile
              label="Meter photo"
              url={meter}
              loading={!!rec.meter_photo_path && !meter && !imagesLoaded}
              onZoom={(url) => setZoom({ url, label: "Meter photo" })}
            />

            {rec.isometric ? (
              <div className="rounded-2xl border border-slate-200 p-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-medium text-slate-500">Pipe drawing</p>
                  <p className="text-[10px] font-semibold text-slate-400">
                    GI {giTotal(normaliseDrawing(rec.isometric)).toFixed(2)} m · MLC{" "}
                    {mlcTotal(normaliseDrawing(rec.isometric)).toFixed(2)} m
                  </p>
                </div>
                <div className="mt-2 overflow-hidden rounded-xl bg-white ring-1 ring-slate-200">
                  <IsometricPreview
                    drawing={normaliseDrawing(rec.isometric)}
                    className="aspect-[1200/620] w-full"
                  />
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <Button
                    onClick={() => void jobcard("pdf")}
                    disabled={!!busy}
                    className="text-xs"
                  >
                    <span className="inline-flex items-center justify-center gap-1.5">
                      <DownloadIcon />
                      {busy === "jobcard-pdf" ? "Building…" : "Job card PDF"}
                    </span>
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => void jobcard("xlsx")}
                    disabled={!!busy}
                    className="text-xs"
                  >
                    <span className="inline-flex items-center justify-center gap-1.5">
                      <DownloadIcon />
                      {busy === "jobcard-xlsx" ? "Building…" : "Job card Excel"}
                    </span>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl bg-slate-50 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-medium text-slate-500">Pipe drawing</p>
                    <p className="text-xs text-slate-400">Not drawn yet.</p>
                  </div>
                  <Button variant="secondary" onClick={onEdit} className="text-xs">
                    Draw route
                  </Button>
                </div>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
              <div className="order-2 space-y-3 sm:order-1">
                <PhotoTile
                  label="Stove photo (on)"
                  url={valve}
                  loading={!!rec.valve_photo_path && !valve && !imagesLoaded}
                  onZoom={(url) => setZoom({ url, label: "Stove photo" })}
                />
                <div>
                  <p className="mb-1 text-[11px] font-medium text-slate-500">GAIL form</p>
                  <button
                    type="button"
                    onClick={() =>
                      form ? setZoom({ url: form, label: "GAIL form" }) : undefined
                    }
                    className="flex max-h-80 min-h-28 w-full items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-slate-50 text-[11px] text-slate-400"
                  >
                    {form ? (
                      <img src={form} alt="GAIL form" className="max-h-80 w-full object-contain" />
                    ) : rec.form_photo_path && !imagesLoaded ? (
                      "Loading form…"
                    ) : (
                      "No form scan"
                    )}
                  </button>
                </div>
              </div>

              <div className="order-1 space-y-3 sm:order-2">
              <div className="rounded-xl bg-brand-50 p-3 text-sm">
                <InfoRow label="Meter number" value={rec.meter_reading ?? "—"} strong />
                <InfoRow
                  label="Initial meter reading"
                  value={
                    rec.initial_meter_reading != null
                      ? String(rec.initial_meter_reading)
                      : "—"
                  }
                />
                <InfoRow label="Meter make" value={rec.meter_make ?? "—"} />
                <InfoRow label="Meter side" value={rec.meter_side ?? "—"} />
                <InfoRow label="GI piping" value={formatMeters(rec.gi_pipe_length_m)} />
                <InfoRow label="MLC piping" value={formatMeters(rec.mlc_pipe_length_m)} />
                <InfoRow label="Pipe drawing" value={rec.isometric ? "Done" : "—"} />
                <InfoRow
                  label="Total piping"
                  value={totalPiping(rec) != null ? formatMeters(totalPiping(rec)) : "—"}
                  strong
                />
                {rec.reported_total_piping_m != null ? (
                  <InfoRow
                    label="Sheet total piping"
                    value={`${Number(rec.reported_total_piping_m).toFixed(2)} m (GI + MLC)`}
                  />
                ) : null}
                <InfoRow label="Work date" value={rec.work_date} />
                {recordedBy ? (
                  <InfoRow
                    label="Recorded by"
                    value={`${recordedBy} · ${stamp(rec.created_at)}`}
                  />
                ) : null}
                {editedBy ? (
                  <InfoRow
                    label="Last edited by"
                    value={`${editedBy} · ${stamp(rec.updated_at)}`}
                  />
                ) : null}
                <InfoRow
                  label="Lock"
                  value={
                    rec.locked_at
                      ? `Locked · ${lockedBy ?? "—"} · ${stamp(rec.locked_at)}`
                      : "Open for editing"
                  }
                />
                {rec.remarks ? <InfoRow label="Remarks" value={rec.remarks} /> : null}
                <InfoRow
                  label="Work scope"
                  value={`${workScopeLabel(row.flat.work_scope)} · ${workStateLabel(
                    row.flat.work_scope,
                    rec,
                  )}`}
                />
              </div>

              {flatPendingItems(row.flat.work_scope, rec).length > 0 ? (
                <div className="rounded-xl bg-amber-50 p-3">
                  <p className="text-sm font-bold text-amber-800">
                    {missingMeterFields(rec, row.flat.work_scope).length > 0
                      ? "Incomplete record"
                      : "Work sign-off pending"}
                  </p>
                  <p className="mt-0.5 text-xs font-medium text-amber-700">
                    Pending: {flatPendingItems(row.flat.work_scope, rec).join(", ")}
                  </p>
                  {missingMeterFields(rec, row.flat.work_scope).length > 0 ? (
                    <Button onClick={onEdit} className="mt-2 w-full text-xs">
                      Complete missing details
                    </Button>
                  ) : (
                    <p className="mt-2 text-[10px] text-amber-700">
                      The supervisor confirms this from the Pending tab.
                    </p>
                  )}
                </div>
              ) : null}

              {rec.sheet_status ? <SheetChecklist sheet={rec.sheet_status} /> : null}

              <MeterHistory record={rec} profileNames={profileNames} />

              <div className="rounded-xl border border-brand-100 bg-brand-50/50 p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-brand-700">
                  For GAIL upload · flat {row.flat.flat_number}
                </p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <Button
                    onClick={() => pdf("meter")}
                    disabled={!!busy || !rec.meter_photo_path}
                    className="text-xs"
                  >
                    <span className="inline-flex items-center justify-center gap-1.5">
                      <DownloadIcon />
                      {busy === "meter" ? "Building…" : "Meter photo PDF"}
                    </span>
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => pdf("form")}
                    disabled={!!busy || !rec.form_photo_path}
                    className="text-xs"
                  >
                    <span className="inline-flex items-center justify-center gap-1.5">
                      <DownloadIcon />
                      {busy === "form" ? "Building…" : "GAIL form PDF"}
                    </span>
                  </Button>
                </div>
                <p className="mt-1.5 text-[10px] text-slate-500">
                  The meter photo PDF is the photo alone — full page, under 1 MB, ready to upload.
                </p>
                <button
                  onClick={meterImage}
                  disabled={!!busy || !rec.meter_photo_path}
                  className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-semibold text-slate-500 underline disabled:opacity-40"
                >
                  <ShareIcon className="h-3 w-3" />
                  {busy === "meter-image" ? "Preparing…" : "Share meter photo"}
                </button>
              </div>

              {isRecordComplete(rec, row.flat.work_scope) ? (
                <Button variant="secondary" onClick={onEdit} className="w-full text-xs">
                  Edit meter details
                </Button>
              ) : null}
            </div>
          </div>
          </>
        ) : (
          <div className="space-y-3">
            <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
              Not recorded yet — the supervisor hasn't added meter details for this flat.
            </p>
            <Button onClick={onEdit} className="w-full py-3">
              Add meter details
            </Button>
          </div>
        )}

        <Button variant="secondary" onClick={() => setEditOpen(true)} className="w-full text-xs">
          Edit flat details
        </Button>
      </div>

      {editOpen ? (
        <FlatEditForm
          flat={row.flat}
          hasRecord={!!rec}
          onClose={() => setEditOpen(false)}
          onSaved={() => {
            setEditOpen(false);
            onClose();
          }}
        />
      ) : null}

      {zoom ? (
        <PhotoLightbox url={zoom.url} label={zoom.label} onClose={() => setZoom(null)} />
      ) : null}
    </Modal>
  );
}

function InfoRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex justify-between gap-3 py-0.5">
      <span className="text-slate-500">{label}</span>
      <span className={strong ? "font-bold text-slate-900" : "font-medium text-slate-800"}>{value}</span>
    </div>
  );
}

function BigPhotoTile({
  label,
  url,
  loading,
  onZoom,
}: {
  label: string;
  url: string | null;
  loading?: boolean;
  onZoom: (u: string) => void;
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <p className="text-[11px] font-medium text-slate-500">{label}</p>
        {url ? <p className="text-[10px] text-slate-400">Tap to enlarge</p> : null}
      </div>
      <button
        type="button"
        onClick={() => (url ? onZoom(url) : undefined)}
        className="flex min-h-[220px] max-h-[52vh] w-full items-center justify-center overflow-hidden rounded-2xl bg-slate-900 text-[11px] text-slate-400"
      >
        {url ? (
          <img src={url} alt={label} className="max-h-[52vh] w-full object-contain" />
        ) : loading ? (
          "Loading photo…"
        ) : (
          "No meter photo"
        )}
      </button>
    </div>
  );
}

function PhotoTile({
  label,
  url,
  loading,
  onZoom,
}: {
  label: string;
  url: string | null;
  loading?: boolean;
  onZoom: (u: string) => void;
}) {
  return (
    <div>
      <p className="mb-1 text-[11px] font-medium text-slate-500">{label}</p>
      <button
        type="button"
        onClick={() => (url ? onZoom(url) : undefined)}
        className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl bg-slate-100 text-[11px] text-slate-400"
      >
        {url ? (
          <img src={url} alt={label} className="h-full w-full object-cover" />
        ) : loading ? (
          "Loading photo…"
        ) : (
          "No photo"
        )}
      </button>
    </div>
  );
}
