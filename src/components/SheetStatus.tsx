import { useMemo, useState } from "react";
import { Card } from "./ui";
import { prettyDate } from "../lib/dates";
import type { MeterFlatRow, SheetFieldStatus, SheetStatus } from "../lib/types";

const STATUS_STYLE: Record<
  SheetFieldStatus,
  { label: string; chip: string; text: string; dot: string }
> = {
  done: {
    label: "Done",
    chip: "bg-emerald-50 text-emerald-700",
    text: "text-emerald-700",
    dot: "bg-emerald-500",
  },
  missing: {
    label: "Missing",
    chip: "bg-amber-50 text-amber-700",
    text: "text-amber-700",
    dot: "bg-amber-400",
  },
  pending: {
    label: "Pending",
    chip: "bg-red-50 text-red-600",
    text: "text-red-600",
    dot: "bg-red-500",
  },
  not_allotted: {
    label: "Not allotted",
    chip: "bg-yellow-50 text-yellow-700",
    text: "text-yellow-700",
    dot: "bg-yellow-400",
  },
  anomaly: {
    label: "Anomaly",
    chip: "bg-fuchsia-50 text-fuchsia-700",
    text: "text-fuchsia-700",
    dot: "bg-fuchsia-500",
  },
  review: {
    label: "Review",
    chip: "bg-orange-50 text-orange-700",
    text: "text-orange-700",
    dot: "bg-orange-400",
  },
  not_recorded: {
    label: "Not recorded",
    chip: "bg-slate-100 text-slate-500",
    text: "text-slate-500",
    dot: "bg-slate-300",
  },
};

const ISSUES: SheetFieldStatus[] = ["anomaly", "review", "pending", "missing", "not_allotted"];

function columns(sheet: SheetStatus) {
  return Object.values(sheet.columns).filter((c) => c.label !== "Sheet remarks");
}

function hasStatus(sheet: SheetStatus, status: SheetFieldStatus) {
  return columns(sheet).some((c) => c.status === status);
}

export function sheetStatusBadge(sheet: SheetStatus | null | undefined) {
  if (!sheet) return null;
  if (hasStatus(sheet, "anomaly")) return STATUS_STYLE.anomaly;
  if (hasStatus(sheet, "review")) return STATUS_STYLE.review;
  if (hasStatus(sheet, "pending")) return STATUS_STYLE.pending;
  if (hasStatus(sheet, "missing")) return STATUS_STYLE.missing;
  if (sheet.columns.bp_no?.status === "not_allotted") {
    return { ...STATUS_STYLE.not_allotted, label: "No BP" };
  }
  if (hasStatus(sheet, "not_allotted")) return STATUS_STYLE.not_allotted;
  if (hasStatus(sheet, "done")) return { ...STATUS_STYLE.done, label: "Sheet done" };
  return { ...STATUS_STYLE.not_recorded, label: "Sheet blank" };
}

export function SheetStatusSummary({ rows }: { rows: MeterFlatRow[] }) {
  const [open, setOpen] = useState(true);
  const sheetRows = useMemo(
    () => rows.filter((r) => r.record?.sheet_status),
    [rows],
  );

  const stats = useMemo(() => {
    const counts = {
      anomaly: 0,
      pending: 0,
      missing: 0,
      noBp: 0,
      review: 0,
      noFlags: 0,
    };
    const gaps = new Map<string, number>();
    for (const row of sheetRows) {
      const sheet = row.record?.sheet_status;
      if (!sheet) continue;
      if (hasStatus(sheet, "anomaly")) counts.anomaly += 1;
      if (hasStatus(sheet, "review")) counts.review += 1;
      if (hasStatus(sheet, "pending")) counts.pending += 1;
      if (hasStatus(sheet, "missing")) counts.missing += 1;
      if (sheet.columns.bp_no?.status === "not_allotted") counts.noBp += 1;
      if (!ISSUES.some((s) => hasStatus(sheet, s))) counts.noFlags += 1;
      for (const c of columns(sheet)) {
        if (ISSUES.includes(c.status)) {
          gaps.set(c.label, (gaps.get(c.label) ?? 0) + 1);
        }
      }
    }
    return {
      counts,
      gaps: [...gaps.entries()]
        .map(([label, count]) => ({ label, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 10),
      appMeterPhotos: sheetRows.filter((r) => r.record?.meter_photo_path).length,
      appForms: sheetRows.filter((r) => r.record?.form_photo_path).length,
      missingMeter: sheetRows
        .filter(
          (r) =>
            r.record?.sheet_status?.columns.meter_photo?.status === "done" &&
            !r.record?.meter_photo_path,
        )
        .map((r) => r.flat.flat_number)
.sort((a, b) => a.localeCompare(b)),
      missingForm: sheetRows
        .filter(
          (r) =>
            r.record?.sheet_status?.columns.gail_form?.status === "done" &&
            !r.record?.form_photo_path,
        )
        .map((r) => r.flat.flat_number)
        .sort((a, b) => a.localeCompare(b)),
    };
  }, [sheetRows]);

  if (sheetRows.length === 0) return null;
  const first = sheetRows[0].record?.sheet_status;
  if (!first) return null;

  const chips = [
    { label: "Anomaly", n: stats.counts.anomaly, style: STATUS_STYLE.anomaly },
    { label: "Pending", n: stats.counts.pending, style: STATUS_STYLE.pending },
    { label: "Missing", n: stats.counts.missing, style: STATUS_STYLE.missing },
    { label: "No BP", n: stats.counts.noBp, style: STATUS_STYLE.not_allotted },
    { label: "Review", n: stats.counts.review, style: STATUS_STYLE.review },
    { label: "No flags", n: stats.counts.noFlags, style: STATUS_STYLE.done },
  ];

  return (
    <Card className="border-l-4 border-brand-400 p-3">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between text-left"
      >
        <div>
          <p className="text-sm font-semibold text-slate-900">Legacy sheet status</p>
          <p className="text-[11px] text-slate-400">
            {sheetRows.length}
            {sheetRows.length !== rows.length ? ` of ${rows.length}` : ""} flats on the sheet · as of{" "}
            {prettyDate(first.status_date)}
          </p>
        </div>
        <span className="text-xs text-slate-400">{open ? "▴" : "▾"}</span>
      </button>

      {open ? (
        <div className="mt-3 space-y-3">
          <div className="grid grid-cols-3 gap-1.5">
            {chips.map((c) => (
              <div key={c.label} className={`rounded-xl px-2 py-1.5 ${c.style.chip}`}>
                <p className="text-[9px] font-semibold uppercase tracking-wide">{c.label}</p>
                <p className="text-base font-bold">{c.n}</p>
              </div>
            ))}
          </div>

          {stats.gaps.length > 0 ? (
            <div>
              <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Most common gaps
              </p>
              <div className="space-y-1">
                {stats.gaps.map((g) => (
                  <div key={g.label} className="flex items-center justify-between text-xs">
                    <span className="text-slate-600">{g.label}</span>
                    <span className="font-semibold text-slate-800">{g.count} flats</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div className="rounded-xl bg-slate-50 p-2.5 text-[11px] text-slate-600">
            <b>{stats.appMeterPhotos}</b> of {sheetRows.length} meter photos ·{" "}
            <b>{stats.appForms}</b> of {sheetRows.length} GAIL forms are now in the app.
          </div>

          {stats.missingMeter.length > 0 || stats.missingForm.length > 0 ? (
            <div className="rounded-xl bg-amber-50 p-2.5 text-[11px] text-amber-800">
              <p className="font-semibold">Still to get from a supervisor</p>
              {stats.missingMeter.length > 0 ? (
                <p className="mt-1">
                  <b>Meter photo:</b> {stats.missingMeter.join(", ")}
                </p>
              ) : null}
              {stats.missingForm.length > 0 ? (
                <p className="mt-1">
                  <b>GAIL form:</b> {stats.missingForm.join(", ")}
                </p>
              ) : null}
              <p className="mt-1 text-[10px] text-amber-700">
                The sheet says these were done, but the actual file is not in the app yet.
              </p>
            </div>
          ) : null}

          <p className="text-[10px] leading-relaxed text-slate-400">
            These are the sheet's coloured flags. The percentage on each flat below is the app's
            own completeness, so both can differ. Tap a flat to see its full sheet checklist.
          </p>
        </div>
      ) : null}
    </Card>
  );
}

export function SheetChecklist({ sheet }: { sheet: SheetStatus }) {
  const cols = columns(sheet);
  const remarks = sheet.columns.remarks?.value;

  return (
    <div className="rounded-xl border border-slate-200 p-3">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
        Legacy sheet checklist · as of {prettyDate(sheet.status_date)}
      </p>
      <div className="mt-2 grid gap-x-4 gap-y-1.5 sm:grid-cols-2">
        {cols.map((c) => {
          const style = STATUS_STYLE[c.status];
          return (
            <div key={c.label} className="flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <p className="truncate text-slate-500">{c.label}</p>
                {c.value ? <p className="truncate text-[10px] text-slate-700">{c.value}</p> : null}
              </div>
              <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${style.chip}`}>
                {style.label}
              </span>
            </div>
          );
        })}
      </div>
      {remarks ? (
        <p className="mt-2 rounded-lg bg-slate-50 p-2 text-xs text-slate-600">
          <b>Sheet remark:</b> {remarks}
        </p>
      ) : null}
      <p className="mt-2 text-[10px] leading-relaxed text-slate-400">
        This is the sheet's checklist only. Actual meter photos and GAIL form scans still need to be
        uploaded to the app.
      </p>
    </div>
  );
}
