import { useMemo, useState, type ReactNode } from "react";
import { Button } from "./ui";
import { useBackLayer } from "../lib/back";
import { saveIsometricDrawing } from "../lib/db";
import { todayISO } from "../lib/dates";
import { useAuth } from "../context/AuthContext";
import {
  appendMeterEdit,
  meterChanges,
  newMeterEdit,
  wasMeterLocked,
} from "../lib/meterHistory";
import {
  ISO_DIRS,
  ISO_ITEMS,
  ISO_ITEM_ORDER,
  giTotal,
  hasDrawing,
  isoItemIcon,
  isoMeterIcon,
  isometricSvg,
  mlcTotal,
  newItem,
  newMlcSegment,
  newSegment,
  normaliseDrawing,
  round2,
  type IsoDir,
  type IsoItem,
  type IsometricDrawing,
  type IsoRun,
  type IsoItemType,
  type MlcRun,
} from "../lib/isometric";
import { buildJobCardExcel, buildJobCardPdf, jobCardFileName, shareJobCard } from "../lib/jobcard";
import type { MeterRecord, SiteFlat } from "../lib/types";

type RunKey = "gi" | "mlc";
type Keypad = { mode: "gi"; dir: IsoDir; editId: string | null } | { mode: "mlc" };

const METRE_CHIPS = [0.3, 0.5, 0.8, 1, 1.5, 2, 3];
const FEET_CHIPS = [1, 2, 3, 4, 5, 6, 8, 10];
const FT_TO_M = 0.3048;

function toMetres(value: string, unit: "m" | "ft"): number {
  const n = Number(value.trim().replace(",", "."));
  if (!Number.isFinite(n) || n <= 0) return 0;
  return round2(unit === "m" ? n : n * FT_TO_M);
}

function metreText(m: number | null | undefined): string {
  return m != null && m > 0 ? `${m.toFixed(2)} m` : "—";
}

export function IsometricEditor({
  siteName,
  flat,
  record,
  profileId,
  workDate,
  onClose,
  onSaved,
}: {
  siteName: string;
  flat: SiteFlat;
  record: MeterRecord | null;
  profileId: string;
  workDate?: string;
  onClose: () => void;
  onSaved?: (row: MeterRecord) => void;
}) {
  const [drawing, setDrawing] = useState<IsometricDrawing>(() =>
    normaliseDrawing(record?.isometric),
  );
  const [history, setHistory] = useState<IsometricDrawing[]>([]);
  const [tab, setTab] = useState<RunKey>("gi");
  const [keypad, setKeypad] = useState<Keypad | null>(null);
  const [input, setInput] = useState("");
  const [unit, setUnit] = useState<"m" | "ft">("m");
  const [keypadError, setKeypadError] = useState<string | null>(null);
  const [itemFlash, setItemFlash] = useState<string | null>(null);
  const [fittingAt, setFittingAt] = useState<number | null>(null);
  const [savedRow, setSavedRow] = useState<MeterRecord | null>(record);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const [outputBusy, setOutputBusy] = useState<"pdf" | "xlsx" | null>(null);

  const { profile } = useAuth();
  const profileName = profile?.display_name ?? "Supervisor";

  const giRun = drawing.gi;
  const mlcRun = drawing.mlc;
  const items = tab === "gi" ? giRun.items : mlcRun.items;
  const gi = giTotal(drawing);
  const mlc = mlcTotal(drawing);
  const total = round2(gi + mlc);
  const has = hasDrawing(drawing);
  const reported = record?.reported_total_piping_m ?? null;
  const totalMismatch = reported != null && total > 0 && Math.abs(total - reported) > 0.15;
  const existingGi = record?.gi_pipe_length_m ?? null;
  const existingMlc = record?.mlc_pipe_length_m ?? null;
  const giMismatch = existingGi != null && gi > 0 && Math.abs(gi - existingGi) > 0.05;
  const mlcMismatch = existingMlc != null && mlc > 0 && Math.abs(mlc - existingMlc) > 0.05;

  const preview = useMemo(
    () =>
      isometricSvg(drawing, {
        width: 1200,
        height: 620,
        grid: true,
        totals: "full",
        background: "#ffffff",
        fontScale: 1.3,
      }),
    [drawing],
  );

  /** Every change goes through here so undo can step back. */
  const commit = (next: IsometricDrawing) => {
    setHistory((h) => [...h.slice(-29), drawing]);
    setDrawing(next);
    setDirty(true);
    setError(null);
  };

  const withGi = (next: IsoRun): IsometricDrawing => ({ ...drawing, gi: next });
  const withMlc = (next: MlcRun): IsometricDrawing => ({ ...drawing, mlc: next });
  const withItems = (runKey: RunKey, nextItems: IsoItem[]): IsometricDrawing =>
    runKey === "gi"
      ? withGi({ ...giRun, items: nextItems })
      : withMlc({ ...mlcRun, items: nextItems });

  const openSegmentKeypad = (dir: IsoDir, editId: string | null = null) => {
    const existing = editId ? giRun.segments.find((s) => s.id === editId) ?? null : null;
    setKeypad({ mode: "gi", dir, editId });
    setInput(existing ? String(existing.length_m) : "");
    setUnit("m");
    setKeypadError(null);
  };

  const addMlcDirection = (dir: IsoDir) => {
    commit(withMlc({ ...mlcRun, segments: [...mlcRun.segments, newMlcSegment(dir)] }));
    if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(8);
  };

  const openMlcKeypad = () => {
    setKeypad({ mode: "mlc" });
    setInput(mlcRun.total_m != null ? String(mlcRun.total_m) : "");
    setUnit("m");
    setKeypadError(null);
  };

  const confirmKeypad = () => {
    const metres = toMetres(input, unit);
    if (metres <= 0) {
      setKeypadError("Enter a length more than 0.");
      return;
    }
    if (metres > 60) {
      setKeypadError("That looks too long. Check the length.");
      return;
    }
    if (!keypad) return;
    if (keypad.mode === "mlc") {
      commit(withMlc({ ...mlcRun, total_m: metres }));
    } else {
      const segments = keypad.editId
        ? giRun.segments.map((s) => (s.id === keypad.editId ? { ...s, length_m: metres } : s))
        : [...giRun.segments, newSegment(keypad.dir, metres)];
      commit(withGi({ ...giRun, segments }));
    }
    setKeypad(null);
    setError(null);
  };

  const addItem = (type: IsoItemType, after?: number) => {
    const segmentCount = tab === "gi" ? giRun.segments.length : mlcRun.segments.length;
    const at = Math.max(0, Math.min(segmentCount, Math.round(after ?? segmentCount)));
    commit(withItems(tab, [...items, newItem(type, at)]));
    setItemFlash(
      `${ISO_ITEMS[type].label} added ${
        at === 0 ? "at the meter port" : `after turn ${at}`
      } on ${tab.toUpperCase()}`,
    );
    if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(8);
    window.setTimeout(() => setItemFlash(null), 2500);
    setFittingAt(null);
  };

  const removeItem = (id: string) => {
    commit(withItems(tab, items.filter((i) => i.id !== id)));
  };

  const removeSegment = (runKey: RunKey, id: string) => {
    if (runKey === "gi") {
      const index = giRun.segments.findIndex((s) => s.id === id);
      if (index < 0) return;
      const segments = giRun.segments.filter((_, i) => i !== index);
      const nextItems = giRun.items
        .map((item) => (item.after > index ? { ...item, after: item.after - 1 } : item))
        .filter((item) => item.after <= segments.length);
      commit(withGi({ ...giRun, segments, items: nextItems }));
    } else {
      const index = mlcRun.segments.findIndex((s) => s.id === id);
      if (index < 0) return;
      const segments = mlcRun.segments.filter((_, i) => i !== index);
      const nextItems = mlcRun.items
        .map((item) => (item.after > index ? { ...item, after: item.after - 1 } : item))
        .filter((item) => item.after <= segments.length);
      commit(withMlc({ ...mlcRun, segments, items: nextItems }));
    }
  };

  const undoLast = () => {
    if (history.length === 0) return;
    const previous = history[history.length - 1];
    setHistory(history.slice(0, -1));
    setDrawing(previous);
    setDirty(true);
    setError(null);
  };

  const persist = async (): Promise<MeterRecord | null> => {
    if (!has) {
      setError("Add at least one GI or MLC turn.");
      return null;
    }
    const before = savedRow ?? record;
    if (before?.locked_at) {
      setError("Unlock the record before editing the drawing.");
      return null;
    }
    setSaving(true);
    setError(null);
    try {
      const giValue = drawing.gi.segments.length > 0 ? giTotal(drawing) : null;
      const mlcValue = mlcRun.total_m;
      const nextValues: Partial<MeterRecord> = {
        ...(before ?? {}),
        gi_pipe_length_m: giValue ?? before?.gi_pipe_length_m ?? null,
        mlc_pipe_length_m: mlcValue ?? before?.mlc_pipe_length_m ?? null,
        isometric: drawing,
      };
      const editHistory = !before
        ? [newMeterEdit(profileId, profileName, "created", [])]
        : wasMeterLocked(before)
          ? (() => {
              const changes = meterChanges(before, nextValues);
              return changes.length
                ? appendMeterEdit(
                    before,
                    newMeterEdit(profileId, profileName, "edited", changes),
                  )
                : undefined;
            })()
          : undefined;

      const row = await saveIsometricDrawing({
        site_flat_id: flat.id,
        location_id: flat.location_id,
        isometric: drawing,
        gi_pipe_length_m: giValue,
        mlc_pipe_length_m: mlcValue,
        work_date: workDate ?? record?.work_date ?? savedRow?.work_date ?? todayISO(),
        updated_by_profile_id: profileId,
        edit_history: editHistory,
        created_by_profile_id: before ? undefined : profileId,
      });
      if (!row) throw new Error("Could not save the drawing.");
      setSavedRow(row);
      setDirty(false);
      setSavedFlash(true);
      window.setTimeout(() => setSavedFlash(false), 2500);
      onSaved?.(row);
      return row;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the drawing.");
      return null;
    } finally {
      setSaving(false);
    }
  };

  const tryClose = () => {
    if (saving) return;
    if (dirty) setConfirmClose(true);
    else onClose();
  };

  const closeSaving = async () => {
    const row = await persist();
    if (row) {
      setConfirmClose(false);
      onClose();
    }
  };

  const downloadPdf = async () => {
    let row = savedRow;
    if (dirty) {
      row = await persist();
      if (!row) return;
    }
    if (!row?.isometric) {
      setError("Save the drawing first.");
      return;
    }
    setOutputBusy("pdf");
    setError(null);
    try {
      const doc = await buildJobCardPdf(siteName, flat, row);
      await shareJobCard(doc, jobCardFileName(siteName, flat.flat_number, "pdf"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not build the job card PDF.");
    } finally {
      setOutputBusy(null);
    }
  };

  const downloadExcel = async () => {
    let row = savedRow;
    if (dirty) {
      row = await persist();
      if (!row) return;
    }
    if (!row?.isometric) {
      setError("Save the drawing first.");
      return;
    }
    setOutputBusy("xlsx");
    setError(null);
    try {
      const blob = await buildJobCardExcel(siteName, flat, row);
      await shareJobCard(blob, jobCardFileName(siteName, flat.flat_number, "xlsx"));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not build the job card Excel.");
    } finally {
      setOutputBusy(null);
    }
  };

  useBackLayer(true, tryClose);
  useBackLayer(!!keypad, () => setKeypad(null));
  useBackLayer(fittingAt !== null, () => setFittingAt(null));
  useBackLayer(confirmClose, () => setConfirmClose(false));

  const pad: (IsoDir | null)[] = ["left", "up", "in", null, null, null, "out", "down", "right"];

  const renderFittings = (after: number) =>
    items
      .filter((item) => item.after === after)
      .map((item) => (
        <div
          key={item.id}
          className="ml-4 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50/80 px-2 py-1.5"
        >
          <span
            className="flex h-5 w-5 shrink-0 items-center justify-center"
            dangerouslySetInnerHTML={{ __html: isoItemIcon(item.type, 20) }}
          />
          <p className="min-w-0 flex-1 text-xs font-semibold text-slate-700">
            {ISO_ITEMS[item.type].label}
          </p>
          <button
            onClick={() => removeItem(item.id)}
            className="rounded-lg px-2 py-1 text-sm font-semibold text-slate-400 active:bg-slate-100"
            aria-label="Remove fitting"
          >
            ×
          </button>
        </div>
      ));

  const renderAddFitting = (after: number) => (
    <div className="ml-4">
      <button
        onClick={() => setFittingAt(after)}
        className="flex w-full items-center justify-center rounded-lg border border-dashed border-slate-300 py-1.5 text-[11px] font-semibold text-slate-500 active:bg-slate-50"
      >
        + Add fitting {after === 0 ? "at the meter port" : `after turn ${after}`}
      </button>
    </div>
  );

  const flowRow = (id: string, after: number, content: ReactNode) => (
    <div key={id} className="space-y-2">
      {content}
      {renderFittings(after)}
      {renderAddFitting(after)}
    </div>
  );

  return (
    <div className="fixed inset-0 z-[75] flex flex-col bg-slate-100">
      <header className="shrink-0 border-b border-slate-200 bg-white px-4 pb-3 pt-[calc(env(safe-area-inset-top)+0.7rem)]">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-2">
          <button
            onClick={tryClose}
            disabled={saving}
            className="rounded-xl px-2 py-1 text-sm font-semibold text-brand-700 active:bg-brand-50 disabled:opacity-40"
          >
            ← Back
          </button>
          <div className="min-w-0 text-center">
            <p className="truncate text-sm font-bold text-slate-900">Pipe drawing</p>
            <p className="truncate text-[11px] text-slate-400">
              Flat {flat.flat_number} · {siteName}
            </p>
          </div>
          <button
            onClick={() => void persist()}
            disabled={saving || !has}
            className="rounded-xl px-2 py-1 text-xs font-semibold text-brand-700 active:bg-brand-50 disabled:opacity-40"
          >
            {saving ? "Saving…" : savedFlash ? "Saved" : "Save"}
          </button>
        </div>
      </header>

      <div className="shrink-0 border-b border-slate-200 bg-slate-100 px-3 pb-2 pt-1">
        <div className="mx-auto max-w-2xl space-y-2">
          <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
            <div className="relative aspect-[1200/620] w-full iso-preview">
              <div dangerouslySetInnerHTML={{ __html: preview }} />
              {!has ? (
                <div className="pointer-events-none absolute inset-x-3 bottom-3 flex justify-center">
                  <div className="rounded-xl bg-white/95 px-3 py-2 text-center shadow-sm ring-1 ring-slate-200">
                    <p className="text-sm font-bold text-slate-800">Start at the meter ports</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      Tap a direction below, then enter that turn&rsquo;s length.
                    </p>
                  </div>
                </div>
              ) : null}
            </div>
            <div className="grid grid-cols-3 divide-x divide-slate-100 border-t border-slate-100 text-center">
              <div className="p-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">GI</p>
                <p className="text-sm font-bold text-slate-900">{metreText(gi)}</p>
              </div>
              <div className="p-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">MLC</p>
                <p className="text-sm font-bold text-red-600">{metreText(mlc)}</p>
              </div>
              <div className="p-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Total</p>
                <p className="text-sm font-bold text-brand-800">{metreText(total)}</p>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-1.5 rounded-xl bg-slate-200/70 p-1">
            <button
              onClick={() => setTab("gi")}
              className={`rounded-lg py-1.5 text-sm font-bold ${
                tab === "gi" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"
              }`}
            >
              GI pipe
            </button>
            <button
              onClick={() => setTab("mlc")}
              className={`rounded-lg py-1.5 text-sm font-bold ${
                tab === "mlc" ? "bg-white text-red-600 shadow-sm" : "text-slate-500"
              }`}
            >
              MLC pipe
            </button>
          </div>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 pb-36">
        <div className="mx-auto max-w-2xl space-y-3">
          <div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-slate-900">Fittings</p>
                <p className="text-[11px] text-slate-400">
                  Tap to add at the end of the {tab.toUpperCase()} run, or use + between turns
                  below.
                </p>
              </div>
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  tab === "gi" ? "bg-slate-100 text-slate-600" : "bg-red-50 text-red-600"
                }`}
              >
                {tab.toUpperCase()}
              </span>
            </div>

            <div className="mt-2 grid grid-cols-4 gap-1.5">
              {ISO_ITEM_ORDER.map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => addItem(type)}
                  className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 px-1 py-2 active:border-brand-400 active:bg-brand-50"
                >
                  <span
                    className="flex h-7 w-7 items-center justify-center"
                    dangerouslySetInnerHTML={{ __html: isoItemIcon(type, 28) }}
                  />
                  <span className="mt-0.5 block text-center text-[9px] font-semibold leading-tight text-slate-600">
                    {ISO_ITEMS[type].label}
                  </span>
                </button>
              ))}
              <div className="flex flex-col items-center justify-center rounded-xl border border-slate-100 bg-white px-1 py-2 opacity-80">
                <span
                  className="flex h-7 w-7 items-center justify-center"
                  dangerouslySetInnerHTML={{ __html: isoMeterIcon(28) }}
                />
                <span className="mt-0.5 block text-center text-[9px] font-semibold leading-tight text-slate-500">
                  Meter
                </span>
                <span className="text-[8px] leading-none text-slate-400">fixed</span>
              </div>
            </div>

            {itemFlash ? (
              <p className="mt-2 text-center text-[11px] font-semibold text-emerald-700">
                {itemFlash}
              </p>
            ) : null}
          </div>

          <div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-slate-900">Tap the next direction</p>
                <p className="text-[11px] text-slate-400">
                  {tab === "gi"
                    ? "Each tap asks for that turn's length."
                    : "Each tap moves the red line one step. Enter the final length below."}
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                {tab === "gi" ? giRun.segments.length : mlcRun.segments.length} turns
              </span>
            </div>

            <div className="mx-auto grid max-w-[320px] grid-cols-3 gap-2">
              {pad.map((dir, index) => {
                if (!dir) {
                  return (
                    <div
                      key={`gap-${index}`}
                      className="flex items-center justify-center rounded-2xl bg-slate-50 text-[10px] font-semibold uppercase tracking-wide text-slate-300"
                    >
                      {index === 4 ? "M" : ""}
                    </div>
                  );
                }
                const d = ISO_DIRS[dir];
                return (
                  <button
                    key={dir}
                    onClick={() =>
                      tab === "gi" ? openSegmentKeypad(dir) : addMlcDirection(dir)
                    }
                    className={`flex h-[64px] flex-col items-center justify-center rounded-2xl border-2 font-bold transition active:scale-[0.97] ${
                      tab === "gi"
                        ? "border-slate-200 bg-white text-slate-800 active:border-brand-500 active:bg-brand-50"
                        : "border-red-100 bg-red-50/50 text-red-700 active:border-red-400 active:bg-red-50"
                    }`}
                    aria-label={`${d.label} (${d.hint})`}
                  >
                    <span className="text-xl leading-none">{d.arrow}</span>
                    <span className="mt-1 text-[10px] font-semibold uppercase tracking-wide">
                      {d.label}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-center text-[10px] text-slate-400">
              UP / DH · LEFT / R · IN / OUT
            </p>
          </div>

          <div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Flow</p>
              <button
                onClick={undoLast}
                disabled={history.length === 0}
                className="rounded-lg px-2 py-1 text-[11px] font-semibold text-brand-700 active:bg-brand-50 disabled:opacity-40"
              >
                Undo last
              </button>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between rounded-lg bg-slate-50 px-2 py-1.5">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                  Meter port
                </p>
                <p className="text-[10px] text-slate-400">
                  {tab === "gi" ? "GI starts here" : "MLC starts here"}
                </p>
              </div>

              {renderFittings(0)}
              {renderAddFitting(0)}

              {tab === "gi"
                ? giRun.segments.map((seg, index) =>
                    flowRow(
                      seg.id,
                      index + 1,
                      <div className="flex items-center gap-2 rounded-xl border border-slate-100 bg-slate-50/60 px-2.5 py-2">
                        <span className="w-5 text-center text-base text-slate-700">
                          {ISO_DIRS[seg.dir].arrow}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[11px] text-slate-400">Turn {index + 1}</p>
                          <p className="text-sm font-semibold text-slate-800">
                            {ISO_DIRS[seg.dir].label} · {seg.length_m.toFixed(2)} m
                          </p>
                        </div>
                        <button
                          onClick={() => openSegmentKeypad(seg.dir, seg.id)}
                          className="rounded-lg px-2 py-1 text-[11px] font-semibold text-brand-700 active:bg-slate-100"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => removeSegment("gi", seg.id)}
                          className="rounded-lg px-2 py-1 text-sm font-semibold text-slate-400 active:bg-slate-100"
                          aria-label="Remove turn"
                        >
                          ×
                        </button>
                      </div>,
                    ),
                  )
                : mlcRun.segments.map((seg, index) =>
                    flowRow(
                      seg.id,
                      index + 1,
                      <div className="flex items-center gap-2 rounded-xl border border-red-100 bg-red-50/40 px-2.5 py-2">
                        <span className="w-5 text-center text-base text-red-600">
                          {ISO_DIRS[seg.dir].arrow}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[11px] text-red-400">Turn {index + 1}</p>
                          <p className="text-sm font-semibold text-red-800">
                            {ISO_DIRS[seg.dir].label}
                          </p>
                        </div>
                        <button
                          onClick={() => removeSegment("mlc", seg.id)}
                          className="rounded-lg px-2 py-1 text-sm font-semibold text-red-400 active:bg-red-100"
                          aria-label="Remove turn"
                        >
                          ×
                        </button>
                      </div>,
                    ),
                  )}
            </div>

            {tab === "mlc" ? (
              <div className="mt-3 rounded-xl border border-red-100 bg-red-50/50 p-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-red-800">Final MLC length</p>
                    <p className="text-[11px] text-red-500">Measured once, end to end.</p>
                  </div>
                  <button
                    onClick={openMlcKeypad}
                    className="rounded-xl bg-red-600 px-3 py-2 text-xs font-bold text-white active:bg-red-700"
                  >
                    {mlcRun.total_m != null ? "Change" : "Enter length"}
                  </button>
                </div>
                <p className="mt-2 text-center text-2xl font-bold text-red-700">
                  {mlcRun.total_m != null ? `${mlcRun.total_m.toFixed(2)} m` : "—"}
                </p>
              </div>
            ) : null}
          </div>

          {savedRow?.isometric ? (
            <div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Job card output
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                The Excel keeps the GAIL grid and logos. The PDF is ready to print or upload.
              </p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Button
                  onClick={() => void downloadPdf()}
                  disabled={!!outputBusy || saving}
                  className="text-xs"
                >
                  {outputBusy === "pdf" ? "Building…" : "Job card PDF"}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => void downloadExcel()}
                  disabled={!!outputBusy || saving}
                  className="text-xs"
                >
                  {outputBusy === "xlsx" ? "Building…" : "Job card Excel"}
                </Button>
              </div>
            </div>
          ) : null}

          {error ? (
            <p className="rounded-xl bg-red-50 p-2.5 text-sm font-medium text-red-700">{error}</p>
          ) : null}

          {totalMismatch ? (
            <p className="rounded-xl bg-amber-50 p-2.5 text-xs font-medium text-amber-800">
              The sheet says {reported?.toFixed(2)} m total, the drawing is {total.toFixed(2)} m.
              Check the turns before saving.
            </p>
          ) : null}

          {giMismatch || mlcMismatch ? (
            <p className="rounded-xl bg-amber-50 p-2.5 text-xs font-medium text-amber-800">
              Recorded: GI {existingGi != null ? `${existingGi.toFixed(2)} m` : "—"}, MLC{" "}
              {existingMlc != null ? `${existingMlc.toFixed(2)} m` : "—"}. Drawing: GI{" "}
              {gi.toFixed(2)} m, MLC {mlc.toFixed(2)} m. Saving the drawing updates the recorded
              totals.
            </p>
          ) : null}

          <p className="px-2 text-center text-[10px] leading-relaxed text-slate-400">
            GI is measured turn by turn. MLC is direction-only: each tap is one step, and the final
            MLC length is entered once. Tap a fitting to place it at the current end, then continue.
            The drawing auto-scales to fit the job card and keeps the turns and lengths unchanged.
          </p>
        </div>
      </div>

      <footer className="fixed inset-x-0 bottom-0 border-t border-slate-200 bg-white px-4 pb-[calc(env(safe-area-inset-bottom)+0.7rem)] pt-3">
        <div className="mx-auto flex max-w-2xl gap-2">
          <Button
            variant="secondary"
            onClick={tryClose}
            disabled={saving}
            className="px-4 py-4 text-base"
          >
            Close
          </Button>
          <Button
            onClick={() => void persist()}
            disabled={saving || !has}
            className="flex-1 py-4 text-base shadow-md"
          >
            {saving ? "Saving…" : savedFlash ? "Saved" : "Save drawing"}
          </Button>
        </div>
      </footer>

      {fittingAt !== null ? (
        <div
          className="fixed inset-0 z-[80] flex items-end bg-black/40"
          onClick={() => setFittingAt(null)}
        >
          <div
            className="w-full rounded-t-3xl bg-white p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto max-w-md">
              <p className="text-sm font-bold text-slate-900">Add a fitting</p>
              <p className="text-[11px] text-slate-400">
                {fittingAt === 0 ? "At the meter port" : `After turn ${fittingAt}`} ·{" "}
                {tab.toUpperCase()}
              </p>
              <div className="mt-3 grid grid-cols-4 gap-1.5">
                {ISO_ITEM_ORDER.map((type) => (
                  <button
                    key={type}
                    type="button"
                    onClick={() => addItem(type, fittingAt ?? 0)}
                    className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 px-1 py-2 active:border-brand-400 active:bg-brand-50"
                  >
                    <span
                      className="flex h-7 w-7 items-center justify-center"
                      dangerouslySetInnerHTML={{ __html: isoItemIcon(type, 28) }}
                    />
                    <span className="mt-0.5 block text-center text-[9px] font-semibold leading-tight text-slate-600">
                      {ISO_ITEMS[type].label}
                    </span>
                  </button>
                ))}
              </div>
              <Button
                variant="secondary"
                onClick={() => setFittingAt(null)}
                className="mt-3 w-full"
              >
                Cancel
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {keypad ? (
        <div className="fixed inset-0 z-[80] flex items-end bg-black/40" onClick={() => setKeypad(null)}>
          <div
            className="w-full rounded-t-3xl bg-white p-4 pb-[calc(env(safe-area-inset-bottom)+1rem)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto max-w-md">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-bold text-slate-900">
                    {keypad.mode === "mlc"
                      ? "MLC length"
                      : `${ISO_DIRS[keypad.dir].arrow} ${ISO_DIRS[keypad.dir].label} turn`}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {keypad.mode === "mlc"
                      ? "Measure the whole MLC run once."
                      : keypad.editId
                        ? "Change this turn's length."
                        : "Enter the length of this GI turn."}
                  </p>
                </div>
                <div className="flex rounded-lg bg-slate-100 p-0.5">
                  {(["m", "ft"] as const).map((u) => (
                    <button
                      key={u}
                      onClick={() => {
                        if (u === unit) return;
                        const n = Number(input);
                        if (Number.isFinite(n) && n > 0) {
                          const converted = u === "m" ? n * FT_TO_M : n / FT_TO_M;
                          setInput(String(round2(converted)));
                        }
                        setUnit(u);
                      }}
                      className={`rounded-md px-3 py-1 text-[11px] font-bold ${
                        unit === u ? "bg-white text-brand-700 shadow-sm" : "text-slate-500"
                      }`}
                    >
                      {u === "m" ? "Metres" : "Feet"}
                    </button>
                  ))}
                </div>
              </div>

              <div className="mt-2 rounded-2xl bg-slate-50 px-4 py-3 text-right">
                <span className="text-4xl font-bold tabular-nums text-slate-900">
                  {input || "0"}
                </span>
                <span className="ml-1 text-sm font-semibold text-slate-500">{unit}</span>
                <p className="text-[11px] text-slate-400">
                  {unit === "ft"
                    ? `= ${(Number(input || 0) * FT_TO_M).toFixed(2)} m`
                    : `= ${(Number(input || 0) / FT_TO_M).toFixed(2)} ft`}
                </p>
              </div>

              <div className="mt-2 flex gap-1.5 overflow-x-auto pb-0.5">
                {(unit === "m" ? METRE_CHIPS : FEET_CHIPS).map((chip) => (
                  <button
                    key={chip}
                    onClick={() => setInput(String(chip))}
                    className="shrink-0 rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-semibold text-slate-700 active:bg-slate-200"
                  >
                    {chip} {unit}
                  </button>
                ))}
              </div>

              <div className="mt-2 grid grid-cols-3 gap-1.5">
                {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "del"].map((key) => (
                  <button
                    key={key}
                    onClick={() => {
                      setKeypadError(null);
                      if (key === "del") setInput((v) => v.slice(0, -1));
                      else if (key === ".")
                        setInput((v) => (v.includes(".") ? v : v === "" ? "0." : `${v}.`));
                      else setInput((v) => (v.length < 6 ? (v === "0" ? key : `${v}${key}`) : v));
                    }}
                    className={`rounded-xl py-3 text-lg font-bold ${
                      key === "del"
                        ? "bg-slate-100 text-slate-600 active:bg-slate-200"
                        : "bg-slate-50 text-slate-800 active:bg-slate-200"
                    }`}
                  >
                    {key === "del" ? "⌫" : key}
                  </button>
                ))}
              </div>

              {keypadError ? (
                <p className="mt-2 text-center text-xs font-medium text-red-600">{keypadError}</p>
              ) : null}

              <div className="mt-2 flex gap-2">
                <Button variant="secondary" onClick={() => setKeypad(null)} className="px-4 py-3">
                  Cancel
                </Button>
                <Button onClick={confirmKeypad} className="flex-1 py-3">
                  {keypad.mode === "mlc"
                    ? "Set MLC length"
                    : keypad.editId
                      ? "Save turn"
                      : "Add turn"}
                </Button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {confirmClose ? (
        <div className="fixed inset-0 z-[85] flex items-center justify-center bg-black/45 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-4">
            <p className="text-base font-bold text-slate-900">Save the drawing?</p>
            <p className="mt-1 text-xs text-slate-500">
              You have changes that are not saved yet.
            </p>
            <div className="mt-3 space-y-2">
              <Button onClick={() => void closeSaving()} disabled={saving} className="w-full py-3">
                {saving ? "Saving…" : "Save & close"}
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setConfirmClose(false);
                  onClose();
                }}
                disabled={saving}
                className="w-full"
              >
                Discard changes
              </Button>
              <button
                onClick={() => setConfirmClose(false)}
                disabled={saving}
                className="w-full py-1 text-xs font-semibold text-slate-500"
              >
                Keep editing
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
