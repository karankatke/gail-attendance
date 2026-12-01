import { useMemo, useState } from "react";
import { Button } from "./ui";
import { useBackLayer } from "../lib/back";
import { saveIsometricDrawing } from "../lib/db";
import { todayISO } from "../lib/dates";
import {
  ISO_DIRS,
  giTotal,
  hasDrawing,
  isometricSvg,
  mlcTotal,
  newSegment,
  normaliseDrawing,
  round2,
  type IsoDir,
  type IsometricDrawing,
} from "../lib/isometric";
import { buildJobCardExcel, buildJobCardPdf, jobCardFileName, shareJobCard } from "../lib/jobcard";
import type { MeterRecord, SiteFlat } from "../lib/types";

type Keypad =
  | { mode: "segment"; dir: IsoDir; editId: string | null }
  | { mode: "mlc" };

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
  const [tab, setTab] = useState<"gi" | "mlc">("gi");
  const [keypad, setKeypad] = useState<Keypad | null>(null);
  const [input, setInput] = useState("");
  const [unit, setUnit] = useState<"m" | "ft">("m");
  const [keypadError, setKeypadError] = useState<string | null>(null);
  const [savedRow, setSavedRow] = useState<MeterRecord | null>(record);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedFlash, setSavedFlash] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmClose, setConfirmClose] = useState(false);
  const [outputBusy, setOutputBusy] = useState<"pdf" | "xlsx" | null>(null);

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

  const openSegmentKeypad = (dir: IsoDir, editId: string | null = null) => {
    const existing = editId ? drawing.gi.segments.find((s) => s.id === editId) : null;
    setKeypad({ mode: "segment", dir, editId });
    setInput(existing ? String(existing.length_m) : "");
    setUnit("m");
    setKeypadError(null);
  };

  const openMlcKeypad = () => {
    setKeypad({ mode: "mlc" });
    const preset = drawing.mlc.total_m ?? record?.mlc_pipe_length_m ?? null;
    setInput(preset != null ? String(preset) : "");
    setUnit("m");
    setKeypadError(null);
  };

  const addMlcBend = (dir: IsoDir) => {
    setDrawing((d) => ({
      ...d,
      mlc: { ...d.mlc, segments: [...d.mlc.segments, newSegment(dir)] },
    }));
    setDirty(true);
    setError(null);
    if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate?.(8);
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
      setDrawing((d) => ({ ...d, mlc: { ...d.mlc, total_m: metres } }));
    } else if (keypad.editId) {
      setDrawing((d) => ({
        ...d,
        gi: {
          segments: d.gi.segments.map((s) =>
            s.id === keypad.editId ? { ...s, length_m: metres } : s,
          ),
        },
      }));
    } else {
      setDrawing((d) => ({
        ...d,
        gi: { segments: [...d.gi.segments, newSegment(keypad.dir, metres)] },
      }));
    }
    setDirty(true);
    setKeypad(null);
    setError(null);
  };

  const undoLast = () => {
    if (tab === "gi") {
      setDrawing((d) => ({ ...d, gi: { segments: d.gi.segments.slice(0, -1) } }));
    } else {
      setDrawing((d) => ({ ...d, mlc: { ...d.mlc, segments: d.mlc.segments.slice(0, -1) } }));
    }
    setDirty(true);
  };

  const removeGi = (id: string) => {
    setDrawing((d) => ({ ...d, gi: { segments: d.gi.segments.filter((s) => s.id !== id) } }));
    setDirty(true);
  };

  const removeMlc = (id: string) => {
    setDrawing((d) => ({
      ...d,
      mlc: { ...d.mlc, segments: d.mlc.segments.filter((s) => s.id !== id) },
    }));
    setDirty(true);
  };

  const copyGiRoute = () => {
    setDrawing((d) => ({
      ...d,
      mlc: {
        ...d.mlc,
        segments: d.gi.segments.map((s) => newSegment(s.dir)),
      },
    }));
    setDirty(true);
  };

  const persist = async (): Promise<MeterRecord | null> => {
    if (!has) {
      setError("Add at least one GI segment, or set the MLC length.");
      return null;
    }
    setSaving(true);
    setError(null);
    try {
      const row = await saveIsometricDrawing({
        site_flat_id: flat.id,
        location_id: flat.location_id,
        isometric: drawing,
        gi_pipe_length_m: drawing.gi.segments.length > 0 ? giTotal(drawing) : null,
        mlc_pipe_length_m: drawing.mlc.total_m,
        work_date: workDate ?? record?.work_date ?? savedRow?.work_date ?? todayISO(),
        updated_by_profile_id: profileId,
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
  useBackLayer(confirmClose, () => setConfirmClose(false));

  return (
    <div className="fixed inset-0 z-[75] flex flex-col bg-slate-100">
      <header className="border-b border-slate-200 bg-white px-4 pb-3 pt-[calc(env(safe-area-inset-top)+0.7rem)]">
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

      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 pb-36">
        <div className="mx-auto max-w-2xl space-y-3">
          <div className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-slate-200">
            <div className="relative aspect-[1200/620] w-full iso-preview">
              <div dangerouslySetInnerHTML={{ __html: preview }} />
              {!has ? (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="rounded-xl bg-white/90 px-4 py-3 text-center shadow-sm ring-1 ring-slate-200">
                    <p className="text-sm font-bold text-slate-800">Start at the regulator</p>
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
              className={`rounded-lg py-2 text-sm font-bold ${
                tab === "gi" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"
              }`}
            >
              GI pipe
            </button>
            <button
              onClick={() => setTab("mlc")}
              className={`rounded-lg py-2 text-sm font-bold ${
                tab === "mlc" ? "bg-white text-red-600 shadow-sm" : "text-slate-500"
              }`}
            >
              MLC pipe
            </button>
          </div>

          <div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div>
                <p className="text-sm font-bold text-slate-900">
                  {tab === "gi" ? "Tap the next direction" : "Tap the next bend"}
                </p>
                <p className="text-[11px] text-slate-400">
                  {tab === "gi"
                    ? "Each tap asks for that turn's length."
                    : "Bends only. The MLC length is entered once at the end."}
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-500">
                {tab === "gi" ? `${drawing.gi.segments.length} turns` : `${drawing.mlc.segments.length} bends`}
              </span>
            </div>

            <div className="mx-auto grid max-w-[320px] grid-cols-3 gap-2">
              {(["left", "up", "in", "out", null, "right", null, "down", null] as (IsoDir | null)[]).map(
                (dir, index) => {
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
                      onClick={() => {
                        if (tab === "gi") openSegmentKeypad(dir);
                        else addMlcBend(dir);
                      }}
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
                },
              )}
            </div>
            <p className="mt-2 text-center text-[10px] text-slate-400">
              UP / DH · LEFT / R · IN / OUT
            </p>
          </div>

          {tab === "mlc" ? (
            <div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-slate-700">MLC length, end to end</p>
                  <p className="text-[11px] text-slate-400">Measured once, not per bend.</p>
                </div>
                <button
                  onClick={openMlcKeypad}
                  className="rounded-xl bg-red-600 px-3 py-2 text-xs font-bold text-white active:bg-red-700"
                >
                  {drawing.mlc.total_m != null ? "Change" : "Enter length"}
                </button>
              </div>
              <div className="mt-2 rounded-xl bg-red-50 px-3 py-2 text-center">
                <p className="text-2xl font-bold text-red-700">{metreText(drawing.mlc.total_m)}</p>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-red-500">
                  Total MLC
                </p>
              </div>
              <div className="mt-2 flex gap-2">
                <button
                  onClick={copyGiRoute}
                  disabled={drawing.gi.segments.length === 0}
                  className="flex-1 rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 active:bg-slate-200 disabled:opacity-40"
                >
                  Same route as GI
                </button>
                <button
                  onClick={() => {
                    setDrawing((d) => ({ ...d, mlc: { ...d.mlc, segments: [] } }));
                    setDirty(true);
                  }}
                  disabled={drawing.mlc.segments.length === 0}
                  className="flex-1 rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 active:bg-slate-200 disabled:opacity-40"
                >
                  Clear bends
                </button>
              </div>
            </div>
          ) : null}

          <div className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-slate-200">
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                {tab === "gi" ? "GI turns" : "MLC bends"}
              </p>
              <button
                onClick={undoLast}
                disabled={tab === "gi" ? drawing.gi.segments.length === 0 : drawing.mlc.segments.length === 0}
                className="rounded-lg px-2 py-1 text-[11px] font-semibold text-brand-700 active:bg-brand-50 disabled:opacity-40"
              >
                Undo last
              </button>
            </div>

            {tab === "gi" ? (
              drawing.gi.segments.length === 0 ? (
                <p className="rounded-xl bg-slate-50 p-3 text-center text-xs text-slate-400">
                  No GI turns yet.
                </p>
              ) : (
                <div className="space-y-1.5">
                  {drawing.gi.segments.map((seg, index) => (
                    <div
                      key={seg.id}
                      className="flex items-center gap-2 rounded-xl border border-slate-100 bg-slate-50/60 px-2.5 py-2"
                    >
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
                        className="rounded-lg px-2 py-1 text-[11px] font-semibold text-brand-700 active:bg-brand-50"
                      >
                        Edit
                      </button>
                      <button
                        onClick={() => removeGi(seg.id)}
                        className="rounded-lg px-2 py-1 text-sm font-semibold text-slate-400 active:bg-slate-100"
                        aria-label="Remove turn"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )
            ) : drawing.mlc.segments.length === 0 ? (
              <p className="rounded-xl bg-slate-50 p-3 text-center text-xs text-slate-400">
                Tap the bends above, or use “Same route as GI”.
              </p>
            ) : (
              <div className="space-y-1.5">
                {drawing.mlc.segments.map((seg, index) => (
                  <div
                    key={seg.id}
                    className="flex items-center gap-2 rounded-xl border border-red-100 bg-red-50/40 px-2.5 py-2"
                  >
                    <span className="w-5 text-center text-base text-red-600">
                      {ISO_DIRS[seg.dir].arrow}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[11px] text-red-400">Bend {index + 1}</p>
                      <p className="text-sm font-semibold text-red-800">{ISO_DIRS[seg.dir].label}</p>
                    </div>
                    <button
                      onClick={() => removeMlc(seg.id)}
                      className="rounded-lg px-2 py-1 text-sm font-semibold text-red-400 active:bg-red-100"
                      aria-label="Remove bend"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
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
            GI is measured from the regulator, turn by turn. MLC is one run, measured end to end.
            The two totals also fill the GI and MLC fields on the meter record.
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
                      ? "MLC length, end to end"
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
