import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, inputClass } from "./ui";
import { DocumentScanner } from "./DocumentScanner";
import { LengthInput } from "./LengthInput";
import { IsometricEditor } from "./IsometricEditor";
import { IsometricPreview } from "./IsometricPreview";
import { MeterHistory } from "./MeterHistory";
import { useAuth } from "../context/AuthContext";
import { removeRow, saveMeterRecord, setFlatWorkScope, setMeterCheckpoints, setMeterLock } from "../lib/db";
import { todayISO } from "../lib/dates";
import { giTotal, mlcTotal, normaliseDrawing } from "../lib/isometric";
import {
  appendMeterEdit,
  meterChanges,
  meterHistory,
  newMeterEdit,
  wasMeterLocked,
} from "../lib/meterHistory";
import {
  compressImage,
  conversionReady,
  meterPhotoUrl,
  meterPipingReady,
  missingMeterFields,
  uploadMeterPhoto,
} from "../lib/meters";
import { useBackLayer } from "../lib/back";
import { workScopeHint, workScopeLabel, workStateBadge, workStateLabel, WORK_SCOPES } from "../lib/work";
import type { MeterRecord, MeterSide, SiteFlat, WorkScope } from "../lib/types";

type LocalPhoto = { blob: Blob; url: string };
type Removed = { meter: boolean; valve: boolean; form: boolean };

const STEPS = [
  { title: "Meter", hint: "Number and initial reading" },
  { title: "Make & side", hint: "Meter make and LHS / RHS" },
  { title: "Piping", hint: "GI and MLC lengths" },
  { title: "Meter photo", hint: "Clear photo of the meter" },
  { title: "Stove photo", hint: "Stove on, flame visible" },
  { title: "GAIL form", hint: "Scan the filled form" },
  { title: "Review", hint: "Check everything and save" },
  { title: "Lock", hint: "Lock the finished record" },
];

const MAKES = ["Greco Gas Meter", "Itron", "Elster"];

/** Full LMC visits every step; conversion-only skips make/side and piping. */
const FLOW_FULL = [0, 1, 2, 3, 4, 5, 6, 7];
const FLOW_CONVERSION = [0, 3, 4, 5, 6, 7];
const LAST_STEP = 7;

function firstIncomplete(rec: MeterRecord | null, scope: SiteFlat["work_scope"]): number {
  if (rec?.locked_at) return LAST_STEP;
  if (!rec || !rec.meter_reading?.trim() || rec.initial_meter_reading == null) return 0;
  if (scope === "full_lmc") {
    if (!rec.meter_make?.trim() || !rec.meter_side) return 1;
    if (
      rec.gi_pipe_length_m == null ||
      rec.gi_pipe_length_m <= 0 ||
      rec.mlc_pipe_length_m == null ||
      rec.mlc_pipe_length_m <= 0
    ) {
      return 2;
    }
  }
  if (!rec.meter_photo_path) return 3;
  if (!rec.valve_photo_path) return 4;
  if (!rec.form_photo_path) return 5;
  const needsMeterSign = scope === "full_lmc" && !rec.meter_piping_done_at;
  if (needsMeterSign || !rec.conversion_done_at) return 6;
  return LAST_STEP;
}

function parseNumber(value: string): number | null {
  const t = value.trim().replace(/\s+/g, "").replace(",", ".");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export function SupervisorMeterWizard({
  siteName,
  flat,
  record,
  profileId,
  onClose,
  onSaved,
}: {
  siteName: string;
  flat: SiteFlat;
  record: MeterRecord | null;
  profileId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [savedRecord, setSavedRecord] = useState<MeterRecord | null>(record);
  const [scope, setScope] = useState<WorkScope>(flat.work_scope ?? "full_lmc");
  const [scopeOpen, setScopeOpen] = useState(false);
  const flow = scope === "conversion_only" ? FLOW_CONVERSION : FLOW_FULL;
  const [pos, setPos] = useState(() => {
    const first = firstIncomplete(record, scope);
    const index = flow.indexOf(first);
    return index >= 0 ? index : Math.max(0, flow.length - 1);
  });
  const step = flow[pos];
  const last = pos === flow.length - 1;
  const [reading, setReading] = useState(record?.meter_reading ?? "");
  const [initialReading, setInitialReading] = useState(
    record?.initial_meter_reading != null ? String(record.initial_meter_reading) : "",
  );
  const [make, setMake] = useState(record?.meter_make ?? "");
  const [side, setSide] = useState<MeterSide | null>(record?.meter_side ?? null);
  const [giPipe, setGiPipe] = useState<number | null>(record?.gi_pipe_length_m ?? null);
  const [mlcPipe, setMlcPipe] = useState<number | null>(record?.mlc_pipe_length_m ?? null);
  const [workDate, setWorkDate] = useState(record?.work_date ?? todayISO());
  const [remarks, setRemarks] = useState(record?.remarks ?? "");
  const [meter, setMeter] = useState<LocalPhoto | null>(null);
  const [valve, setValve] = useState<LocalPhoto | null>(null);
  const [formScan, setFormScan] = useState<LocalPhoto | null>(null);
  const [remoteMeter, setRemoteMeter] = useState<string | null>(null);
  const [remoteValve, setRemoteValve] = useState<string | null>(null);
  const [remoteForm, setRemoteForm] = useState<string | null>(null);
  const [removed, setRemoved] = useState<Removed>({
    meter: false,
    valve: false,
    form: false,
  });
  const [scanOpen, setScanOpen] = useState(false);
  const [isoOpen, setIsoOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);
  const mainRef = useRef<HTMLDivElement>(null);

  const { profile } = useAuth();
  const profileName = profile?.display_name ?? "Supervisor";
  const locked = !!savedRecord?.locked_at;
  const history = meterHistory(savedRecord);
  const lockEntry = [...history].reverse().find((e) => e.action === "locked");
  const lockedByName =
    lockEntry?.by_name ??
    (savedRecord?.locked_by_profile_id === profileId ? profileName : "Supervisor");
  const lockedAtLabel = savedRecord?.locked_at
    ? new Date(savedRecord.locked_at).toLocaleString("en-IN", {
        day: "2-digit",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
  const createdEntry = history.find((e) => e.action === "created");
  const recordedByName =
    createdEntry?.by_name ??
    (savedRecord?.created_by_profile_id === profileId ? profileName : "another supervisor");

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      meterPhotoUrl(savedRecord?.meter_photo_path ?? null),
      meterPhotoUrl(savedRecord?.valve_photo_path ?? null),
      meterPhotoUrl(savedRecord?.form_photo_path ?? null),
    ]).then(([m, v, f]) => {
      if (cancelled) return;
      setRemoteMeter(m);
      setRemoteValve(v);
      setRemoteForm(f);
    });
    return () => {
      cancelled = true;
    };
  }, [
    savedRecord?.meter_photo_path,
    savedRecord?.valve_photo_path,
    savedRecord?.form_photo_path,
  ]);

  const initialNum = parseNumber(initialReading);
  const hasMeter = !removed.meter && (!!meter || !!savedRecord?.meter_photo_path);
  const hasValve = !removed.valve && (!!valve || !!savedRecord?.valve_photo_path);
  const hasForm = !removed.form && (!!formScan || !!savedRecord?.form_photo_path);
  const meterPreview = meter?.url ?? (removed.meter ? null : remoteMeter);
  const valvePreview = valve?.url ?? (removed.valve ? null : remoteValve);
  const formPreview = formScan?.url ?? (removed.form ? null : remoteForm);
  const totalPiping = giPipe != null && mlcPipe != null ? giPipe + mlcPipe : null;

  const hasAny =
    reading.trim() !== "" ||
    initialReading.trim() !== "" ||
    make.trim() !== "" ||
    side != null ||
    giPipe != null ||
    mlcPipe != null ||
    !!meter ||
    !!valve ||
    !!formScan ||
    !!savedRecord;

  const missing = missingMeterFields(
    {
      meter_reading: reading.trim() || null,
      initial_meter_reading: initialNum,
      meter_make: make.trim() || null,
      meter_side: side,
      gi_pipe_length_m: giPipe,
      mlc_pipe_length_m: mlcPipe,
      meter_photo_path: hasMeter ? "set" : null,
      valve_photo_path: hasValve ? "set" : null,
      form_photo_path: hasForm ? "set" : null,
    },
    scope,
  );
  const complete = missing.length === 0;
  const currentPartial: Partial<MeterRecord> = {
    meter_reading: reading.trim() || null,
    initial_meter_reading: initialNum,
    meter_make: make.trim() || null,
    meter_side: side,
    gi_pipe_length_m: giPipe,
    mlc_pipe_length_m: mlcPipe,
    meter_photo_path: hasMeter ? "set" : null,
    valve_photo_path: hasValve ? "set" : null,
    form_photo_path: hasForm ? "set" : null,
  };
  const meterReady = meterPipingReady(currentPartial);
  const convReady = conversionReady(currentPartial);
  const readyToLock =
    complete &&
    (scope !== "full_lmc" || !!savedRecord?.meter_piping_done_at) &&
    !!savedRecord?.conversion_done_at;

  const scrollTop = () => {
    mainRef.current?.scrollTo({ top: 0, behavior: "smooth" });
  };

  const validateStep = (): string | null => {
    if (step === 0 && initialReading.trim() !== "" && initialNum == null) {
      return "Initial meter reading must be a number.";
    }
    if (step === 2 && (giPipe === 0 || mlcPipe === 0)) {
      return "GI and MLC piping must be more than 0, or left blank until measured.";
    }
    return null;
  };

  const persist = async (): Promise<{ ok: boolean; row: MeterRecord | null }> => {
    if (locked) return { ok: true, row: savedRecord };
    if (!hasAny) return { ok: true, row: null };
    const changed =
      (reading.trim() || null) !== (savedRecord?.meter_reading ?? null) ||
      initialNum !== (savedRecord?.initial_meter_reading ?? null) ||
      (make.trim() || null) !== (savedRecord?.meter_make ?? null) ||
      side !== (savedRecord?.meter_side ?? null) ||
      giPipe !== (savedRecord?.gi_pipe_length_m ?? null) ||
      mlcPipe !== (savedRecord?.mlc_pipe_length_m ?? null) ||
      workDate !== (savedRecord?.work_date ?? todayISO()) ||
      (remarks.trim() || null) !== (savedRecord?.remarks ?? null) ||
      !!meter ||
      !!valve ||
      !!formScan ||
      removed.meter ||
      removed.valve ||
      removed.form;
    if (!changed) return { ok: true, row: savedRecord };
    if (initialReading.trim() !== "" && initialNum == null) {
      setError("Initial meter reading must be a number.");
      return { ok: false, row: null };
    }
    if (giPipe === 0 || mlcPipe === 0) {
      setError("GI and MLC piping must be more than 0, or left blank until measured.");
      return { ok: false, row: null };
    }
    setSaving(true);
    setSaveState("saving");
    setError(null);
    try {
      const meterPath = removed.meter
        ? null
        : meter
          ? await uploadMeterPhoto(flat.location_id, flat.id, "meter", meter.blob)
          : savedRecord?.meter_photo_path ?? null;
      const valvePath = removed.valve
        ? null
        : valve
          ? await uploadMeterPhoto(flat.location_id, flat.id, "valve", valve.blob)
          : savedRecord?.valve_photo_path ?? null;
      const formPath = removed.form
        ? null
        : formScan
          ? await uploadMeterPhoto(flat.location_id, flat.id, "form", formScan.blob)
          : savedRecord?.form_photo_path ?? null;

      const isComplete =
        missingMeterFields(
          {
            meter_reading: reading.trim() || null,
            initial_meter_reading: initialNum,
            meter_make: make.trim() || null,
            meter_side: side,
            gi_pipe_length_m: giPipe,
            mlc_pipe_length_m: mlcPipe,
            meter_photo_path: meterPath,
            valve_photo_path: valvePath,
            form_photo_path: formPath,
          },
          scope,
        ).length === 0;

      const before = savedRecord ?? record;
      const nextValues: Partial<MeterRecord> = {
        ...(before ?? {}),
        meter_reading: reading.trim() || null,
        initial_meter_reading: initialNum,
        meter_make: make.trim() || null,
        meter_side: side,
        gi_pipe_length_m: giPipe,
        mlc_pipe_length_m: mlcPipe,
        work_date: workDate,
        remarks: remarks.trim() || null,
        meter_photo_path: meterPath,
        valve_photo_path: valvePath,
        form_photo_path: formPath,
        isometric: before?.isometric ?? null,
      };
      const editHistory = !before
        ? [newMeterEdit(profileId, profileName, "created", [])]
        : wasMeterLocked(before)
          ? (() => {
              const changes = meterChanges(before, nextValues);
              if (meter && before?.meter_photo_path && meterPath === before.meter_photo_path) {
                changes.push({
                  field: "meter_photo_path",
                  label: "Meter photo",
                  from: "Saved",
                  to: "Replaced",
                });
              }
              if (valve && before?.valve_photo_path && valvePath === before.valve_photo_path) {
                changes.push({
                  field: "valve_photo_path",
                  label: "Stove photo",
                  from: "Saved",
                  to: "Replaced",
                });
              }
              if (formScan && before?.form_photo_path && formPath === before.form_photo_path) {
                changes.push({
                  field: "form_photo_path",
                  label: "GAIL form",
                  from: "Saved",
                  to: "Replaced",
                });
              }
              return changes.length
                ? appendMeterEdit(
                    before,
                    newMeterEdit(profileId, profileName, "edited", changes),
                  )
                : undefined;
            })()
          : undefined;

      const row = await saveMeterRecord({
        site_flat_id: flat.id,
        location_id: flat.location_id,
        meter_reading: reading.trim() || null,
        initial_meter_reading: initialNum,
        meter_make: make.trim() || null,
        meter_side: side,
        gi_pipe_length_m: giPipe,
        mlc_pipe_length_m: mlcPipe,
        work_date: workDate,
        remarks: remarks.trim() || null,
        meter_photo_path: meterPath,
        valve_photo_path: valvePath,
        form_photo_path: formPath,
        status: isComplete ? "done" : "draft",
        created_by_profile_id: before?.created_by_profile_id ?? profileId,
        updated_by_profile_id: profileId,
        edit_history: editHistory,
      });
      if (!row) throw new Error("Could not save the meter details.");

      setSavedRecord(row);
      if (meter) {
        setRemoteMeter(meter.url);
        setMeter(null);
      } else if (removed.meter) {
        setRemoteMeter(null);
      }
      if (valve) {
        setRemoteValve(valve.url);
        setValve(null);
      } else if (removed.valve) {
        setRemoteValve(null);
      }
      if (formScan) {
        setRemoteForm(formScan.url);
        setFormScan(null);
      } else if (removed.form) {
        setRemoteForm(null);
      }
      setRemoved({ meter: false, valve: false, form: false });
      setSaveState("saved");
      window.setTimeout(() => setSaveState("idle"), 2500);
      return { ok: true, row };
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
      setSaveState("idle");
      return { ok: false, row: null };
    } finally {
      setSaving(false);
    }
  };

  const persistRef = useRef(persist);
  persistRef.current = persist;

  const lockRecord = async () => {
    if (saving || locked) return;
    if (!complete) {
      setError(`Still pending: ${missing.join(", ")}`);
      return;
    }
    const res = await persist();
    if (!res.ok || !res.row) return;
    if (scope === "full_lmc" && !res.row.meter_piping_done_at) {
      setError("Mark meter & piping finished before locking.");
      return;
    }
    if (!res.row.conversion_done_at) {
      setError("Mark conversion finished before locking.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const entry = newMeterEdit(profileId, profileName, "locked", []);
      const updated = await setMeterLock(res.row.id, {
        locked_by_profile_id: profileId,
        locked_at: new Date().toISOString(),
        edit_history: appendMeterEdit(res.row, entry),
      });
      setSavedRecord(updated);
      setSaveState("saved");
      window.setTimeout(() => setSaveState("idle"), 2500);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not lock the record.");
    } finally {
      setSaving(false);
    }
  };

  const unlockRecord = async () => {
    if (saving || !locked || !savedRecord) return;
    setSaving(true);
    setError(null);
    try {
      const entry = newMeterEdit(profileId, profileName, "unlocked", [], "Unlocked to edit");
      const updated = await setMeterLock(savedRecord.id, {
        locked_by_profile_id: null,
        locked_at: null,
        edit_history: appendMeterEdit(savedRecord, entry),
      });
      setSavedRecord(updated);
      setSaveState("saved");
      window.setTimeout(() => setSaveState("idle"), 2500);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not unlock the record.");
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    const saveOnHide = () => {
      if (document.visibilityState === "hidden") {
        void persistRef.current();
      }
    };
    document.addEventListener("visibilitychange", saveOnHide);
    window.addEventListener("pagehide", saveOnHide);
    return () => {
      document.removeEventListener("visibilitychange", saveOnHide);
      window.removeEventListener("pagehide", saveOnHide);
    };
  }, []);

  const markMeterPiping = async () => {
    if (saving || locked) return;
    const res = await persist();
    if (!res.ok || !res.row) return;
    if (!meterPipingReady(res.row)) {
      setError(
        "Meter number, reading, make, side, GI/MLC lengths and the meter photo are needed first.",
      );
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await setMeterCheckpoints(res.row.id, {
        meter_piping_done_at: new Date().toISOString(),
        updated_by_profile_id: profileId,
      });
      setSavedRecord(updated);
      setSaveState("saved");
      window.setTimeout(() => setSaveState("idle"), 2500);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the sign-off.");
    } finally {
      setSaving(false);
    }
  };

  const markConversion = async () => {
    if (saving || locked) return;
    const res = await persist();
    if (!res.ok || !res.row) return;
    if (!conversionReady(res.row)) {
      setError("Meter photo, stove photo and the signed GAIL form are all needed first.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await setMeterCheckpoints(res.row.id, {
        conversion_done_at: new Date().toISOString(),
        updated_by_profile_id: profileId,
      });
      setSavedRecord(updated);
      setSaveState("saved");
      window.setTimeout(() => setSaveState("idle"), 2500);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the sign-off.");
    } finally {
      setSaving(false);
    }
  };

  const changeScope = async (next: WorkScope) => {
    if (saving) return;
    if (next === scope) {
      setScopeOpen(false);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await setFlatWorkScope(flat.id, next);
      setScope(next);
      const nextFlow = next === "conversion_only" ? FLOW_CONVERSION : FLOW_FULL;
      const first = firstIncomplete(savedRecord ?? record, next);
      const index = nextFlow.indexOf(first);
      setPos(index >= 0 ? index : 0);
      setScopeOpen(false);
      scrollTop();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not change the work scope.");
    } finally {
      setSaving(false);
    }
  };

  const next = async () => {
    if (saving) return;
    if (locked && !last) {
      setPos((p) => Math.min(flow.length - 1, p + 1));
      scrollTop();
      return;
    }
    const problem = validateStep();
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    if (last) {
      if (locked) {
        await unlockRecord();
        return;
      }
      if (!complete) {
        if (!hasAny) {
          setError("Add at least one detail before saving.");
          return;
        }
        const res = await persist();
        if (res.ok) onSaved();
        return;
      }
      await lockRecord();
      return;
    }
    if (step === 6 && complete && !readyToLock) {
      setError("Confirm the work sign-offs below before continuing.");
      return;
    }
    const res = await persist();
    if (!res.ok) return;
    setPos((p) => Math.min(flow.length - 1, p + 1));
    scrollTop();
  };

  const goBack = async () => {
    if (saving) return;
    if (locked) {
      if (pos === 0) {
        onClose();
        return;
      }
      setPos((p) => Math.max(0, p - 1));
      scrollTop();
      return;
    }
    if (hasAny) {
      const res = await persist();
      if (!res.ok) return;
    }
    if (pos === 0) {
      onClose();
      return;
    }
    setPos((p) => Math.max(0, p - 1));
    scrollTop();
  };

  const deleteRecord = async () => {
    if (!savedRecord || deleting) return;
    setDeleting(true);
    setError(null);
    try {
      await removeRow("meter_records", savedRecord.id);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete the record");
      setDeleting(false);
    }
  };

  const exit = async () => {
    if (saving) return;
    if (locked) {
      onClose();
      return;
    }
    if (hasAny) {
      const res = await persist();
      if (!res.ok) return;
    }
    onClose();
  };

  useBackLayer(true, () => {
    void goBack();
  });

  const editStep = (n: number) => {
    const index = flow.indexOf(n);
    if (index >= 0) setPos(index);
    scrollTop();
  };

  return (
    <div className="fixed inset-0 z-[65] flex flex-col bg-slate-50">
      <header className="border-b border-slate-200 bg-white px-4 pb-3 pt-[calc(env(safe-area-inset-top)+0.75rem)]">
        <div className="mx-auto max-w-2xl">
          <div className="flex items-center justify-between gap-2">
            <button
              onClick={() => void goBack()}
              disabled={saving}
              className="rounded-xl px-2 py-1 text-sm font-semibold text-brand-700 active:bg-brand-50 disabled:opacity-40"
            >
              ← Back
            </button>
            <div className="min-w-0 text-center">
              <p className="truncate text-sm font-bold text-slate-900">
                Flat {flat.flat_number}
              </p>
              <p className="truncate text-[11px] text-slate-400">
                {siteName} · {workScopeLabel(scope)}
              </p>
            </div>
            <button
              onClick={() => void exit()}
              disabled={saving}
              className="rounded-xl px-2 py-1 text-xs font-semibold text-slate-500 active:bg-slate-100 disabled:opacity-40"
            >
              {saveState === "saving" ? "Saving…" : saveState === "saved" ? "Saved" : locked ? "Close" : "Save & exit"}
            </button>
          </div>
          <div className="mt-2 flex items-center gap-2">
            <span className="shrink-0 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              Step {pos + 1} of {flow.length}
            </span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-brand-600 transition-all"
                style={{ width: `${((pos + 1) / flow.length) * 100}%` }}
              />
            </div>
          </div>
          <p className="mt-1 text-lg font-bold text-slate-900">{STEPS[step].title}</p>
          <p className="text-xs text-slate-400">{STEPS[step].hint}</p>
        </div>
      </header>

      <div ref={mainRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-4 pb-36">
        <div className="mx-auto max-w-2xl space-y-4">
          {error ? (
            <p className="rounded-xl bg-red-50 p-3 text-sm font-medium text-red-700">{error}</p>
          ) : null}

          {locked ? (
            <div className="rounded-xl bg-amber-50 p-3 text-xs font-medium text-amber-800">
              Locked by {lockedByName}
              {lockedAtLabel ? ` on ${lockedAtLabel}` : ""}.{" "}
              {last
                ? "Use Unlock to edit below to make changes."
                : "Open the Lock step to unlock it for editing."}
            </div>
          ) : null}

          <fieldset disabled={locked} className="contents">
          {step === 0 ? (
            <>
              <div
                className={`rounded-2xl p-3 ${
                  scope === "conversion_only" ? "bg-sky-50" : "bg-brand-50"
                }`}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <p
                    className={`text-sm font-bold ${
                      scope === "conversion_only" ? "text-sky-900" : "text-brand-900"
                    }`}
                  >
                    {workScopeLabel(scope)}
                  </p>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${workStateBadge(
                      scope,
                      savedRecord,
                    )}`}
                  >
                    {workStateLabel(scope, savedRecord)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setScopeOpen(true)}
                    className={`ml-auto text-[10px] font-semibold underline ${
                      scope === "conversion_only" ? "text-sky-800" : "text-brand-800"
                    }`}
                  >
                    Change
                  </button>
                </div>
                <p
                  className={`mt-1 text-[11px] leading-relaxed ${
                    scope === "conversion_only" ? "text-sky-800" : "text-brand-800/80"
                  }`}
                >
                  {workScopeHint(scope)}
                </p>
              </div>
              <BigField label="Meter number" hint="Exactly as printed on the meter.">
                <input
                  value={reading}
                  onChange={(e) => setReading(e.target.value)}
                  className={`${inputClass} py-4 text-xl font-semibold`}
                  placeholder="e.g. 2026802473"
                />
              </BigField>
              <BigField label="Initial meter reading" hint="Leave blank if it is not noted yet.">
                <input
                  inputMode="decimal"
                  value={initialReading}
                  onChange={(e) => setInitialReading(e.target.value)}
                  className={`${inputClass} py-4 text-xl font-semibold`}
                  placeholder="e.g. 3"
                />
              </BigField>
              <BigField label="Work date">
                <input
                  type="date"
                  value={workDate}
                  onChange={(e) => setWorkDate(e.target.value || todayISO())}
                  className={`${inputClass} py-3 text-base`}
                />
              </BigField>
            </>
          ) : null}

          {step === 1 ? (
            <>
              <BigField label="Meter make">
                <div className="mb-2 grid grid-cols-2 gap-2">
                  {MAKES.map((m) => (
                    <button
                      key={m}
                      onClick={() => setMake(m)}
                      className={`rounded-xl border-2 px-2 py-3 text-sm font-semibold ${
                        make === m
                          ? "border-brand-600 bg-brand-50 text-brand-700"
                          : "border-slate-200 bg-white text-slate-600 active:bg-slate-50"
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                  <button
                    onClick={() => {
                      if (MAKES.includes(make)) setMake("");
                    }}
                    className={`rounded-xl border-2 px-2 py-3 text-sm font-semibold ${
                      make !== "" && !MAKES.includes(make)
                        ? "border-brand-600 bg-brand-50 text-brand-700"
                        : "border-slate-200 bg-white text-slate-600 active:bg-slate-50"
                    }`}
                  >
                    Other
                  </button>
                </div>
                <input
                  value={make}
                  onChange={(e) => setMake(e.target.value)}
                  className={`${inputClass} py-3 text-base`}
                  placeholder="Or type the make"
                />
              </BigField>
              <BigField label="Meter side">
                <div className="grid grid-cols-2 gap-3">
                  {(["LHS", "RHS"] as MeterSide[]).map((s) => (
                    <button
                      key={s}
                      onClick={() => setSide(s)}
                      className={`rounded-2xl border-2 py-8 text-2xl font-bold ${
                        side === s
                          ? "border-brand-600 bg-brand-50 text-brand-700"
                          : "border-slate-200 bg-white text-slate-600 active:bg-slate-50"
                      }`}
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </BigField>
            </>
          ) : null}

          {step === 2 ? (
            <>
              <div className="rounded-2xl border-2 border-brand-200 bg-brand-50/60 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-brand-900">Draw the pipe route</p>
                    <p className="mt-0.5 text-[11px] text-brand-800/80">
                      Start at the meter ports. Measure every GI turn; tap MLC directions and
                      enter the final MLC length.
                    </p>
                  </div>
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      savedRecord?.isometric
                        ? "bg-emerald-100 text-emerald-700"
                        : "bg-white text-brand-700"
                    }`}
                  >
                    {savedRecord?.isometric ? "Done" : "New"}
                  </span>
                </div>

                {savedRecord?.isometric ? (
                  <div className="mt-2 overflow-hidden rounded-xl bg-white ring-1 ring-brand-100">
                    <IsometricPreview
                      drawing={normaliseDrawing(savedRecord.isometric)}
                      className="aspect-[1200/620] w-full"
                    />
                  </div>
                ) : null}

                <Button onClick={() => setIsoOpen(true)} className="mt-2 w-full py-3">
                  {savedRecord?.isometric ? "Open drawing" : "Start drawing"}
                </Button>
              </div>

              <div className="rounded-2xl bg-brand-50 p-4 text-center">
                <p className="text-xs font-medium text-brand-700">Total piping for this flat</p>
                <p className="mt-1 text-3xl font-bold text-brand-900">
                  {totalPiping != null ? `${totalPiping.toFixed(2)} m` : "—"}
                </p>
                <p className="text-[11px] text-brand-700">GI + MLC</p>
              </div>

              <details className="rounded-xl border border-slate-200 bg-white p-3">
                <summary className="cursor-pointer text-xs font-semibold text-slate-600">
                  Enter totals without drawing
                </summary>
                <div className="mt-3 space-y-3">
                  <LengthInput
                    label="GI piping"
                    value={giPipe}
                    onChange={setGiPipe}
                    hint="Enter feet and inches, or switch to metres."
                  />
                  <LengthInput
                    label="MLC piping"
                    value={mlcPipe}
                    onChange={setMlcPipe}
                    hint="Enter feet and inches, or switch to metres."
                  />
                </div>
              </details>
            </>
          ) : null}

          {step === 3 ? (
            <>
              <PhotoStep
                label="Meter photo"
                hint="Make sure the meter number and make are clearly readable."
                preview={meterPreview}
                removeLabel={
                  meter
                    ? remoteMeter
                      ? "Cancel new photo"
                      : "Remove photo"
                    : "Remove saved photo"
                }
                onPick={(p) => {
                  setMeter(p);
                  setRemoved((r) => ({ ...r, meter: false }));
                }}
                onRemove={() => {
                  if (meter) {
                    setMeter(null);
                    return;
                  }
                  setRemoteMeter(null);
                  setRemoved((r) => ({ ...r, meter: true }));
                }}
              />
              {scope === "full_lmc" ? (
                savedRecord?.meter_piping_done_at ? (
                  <div className="rounded-xl bg-emerald-50 p-3 text-xs font-medium text-emerald-800">
                    Meter &amp; piping confirmed. Conversion is the only work left on this flat.
                  </div>
                ) : (
                  <div className="space-y-2 rounded-2xl border-2 border-brand-200 bg-brand-50/60 p-3">
                    <div>
                      <p className="text-sm font-bold text-brand-900">Meter &amp; piping finished?</p>
                      <p className="mt-0.5 text-[11px] text-brand-800/80">
                        Tap once the GI/MLC piping and meter fixing are physically done. This moves
                        the flat to “meter fixed · conversion left”.
                      </p>
                    </div>
                    <Button
                      variant="secondary"
                      onClick={() => void markMeterPiping()}
                      disabled={saving || !meterReady}
                      className="w-full py-3 text-sm"
                    >
                      Mark meter &amp; piping finished
                    </Button>
                    {!meterReady ? (
                      <p className="text-[10px] text-brand-800/70">
                        Meter number, reading, make, side, GI/MLC lengths and the meter photo are
                        needed first.
                      </p>
                    ) : null}
                  </div>
                )
              ) : null}
            </>
          ) : null}

          {step === 4 ? (
            <PhotoStep
              label="Stove photo (on)"
              hint="Show the stove on with the flame visible."
              preview={valvePreview}
              removeLabel={
                valve
                  ? remoteValve
                    ? "Cancel new photo"
                    : "Remove photo"
                  : "Remove saved photo"
              }
              onPick={(p) => {
                setValve(p);
                setRemoved((r) => ({ ...r, valve: false }));
              }}
              onRemove={() => {
                if (valve) {
                  setValve(null);
                  return;
                }
                setRemoteValve(null);
                setRemoved((r) => ({ ...r, valve: true }));
              }}
            />
          ) : null}

          {step === 5 ? (
            <div className="space-y-3">
              <div className="flex min-h-[36vh] items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed border-slate-300 bg-white">
                {formPreview ? (
                  <img
                    src={formPreview}
                    alt="GAIL form"
                    className="max-h-[40vh] w-full object-contain"
                  />
                ) : (
                  <div className="p-6 text-center">
                    <p className="text-sm font-semibold text-slate-700">No GAIL form scan yet</p>
                    <p className="mt-1 text-xs text-slate-400">
                      Scan the filled and signed form.
                    </p>
                  </div>
                )}
              </div>
              <Button
                onClick={() => setScanOpen(true)}
                className="w-full py-4 text-base"
              >
                {hasForm ? "Rescan the GAIL form" : "Scan the GAIL form"}
              </Button>
              {hasForm ? (
                <button
                  onClick={() => {
                    if (formScan) {
                      setFormScan(null);
                      return;
                    }
                    setRemoteForm(null);
                    setRemoved((r) => ({ ...r, form: true }));
                  }}
                  className="w-full py-2 text-xs font-semibold text-red-600"
                >
                  {formScan
                    ? remoteForm
                      ? "Cancel new scan"
                      : "Remove scan"
                    : "Remove saved scan"}
                </button>
              ) : null}
            </div>
          ) : null}

          {step === 6 ? (
            <>
              <div
                className={`rounded-2xl p-4 ${
                  complete ? "bg-emerald-50" : "bg-amber-50"
                }`}
              >
                <p
                  className={`text-sm font-bold ${
                    complete ? "text-emerald-800" : "text-amber-800"
                  }`}
                >
                  {complete
                    ? readyToLock
                      ? "All details complete"
                      : "Details complete — sign-offs pending"
                    : "Incomplete record"}
                </p>
                <p
                  className={`mt-0.5 text-xs ${
                    complete ? "text-emerald-700" : "text-amber-700"
                  }`}
                >
                  {complete
                    ? readyToLock
                      ? "Everything GAIL needs is recorded."
                      : "Confirm the work sign-offs below."
                    : `Still pending: ${missing.join(", ")}`}
                </p>
              </div>

              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                <ReviewRow
                  label="Meter"
                  value={`${reading.trim() || "—"} · initial ${initialReading.trim() || "—"}`}
                  onEdit={() => editStep(0)}
                />
                {scope === "full_lmc" ? (
                  <>
                    <ReviewRow
                      label="Make & side"
                      value={`${make.trim() || "—"} · ${side ?? "—"}`}
                      onEdit={() => editStep(1)}
                    />
                    <ReviewRow
                      label="Piping"
                      value={`GI ${giPipe != null ? `${giPipe.toFixed(2)} m` : "—"} + MLC ${
                        mlcPipe != null ? `${mlcPipe.toFixed(2)} m` : "—"
                      } = ${totalPiping != null ? `${totalPiping.toFixed(2)} m` : "—"}`}
                      onEdit={() => editStep(2)}
                    />
                    <ReviewRow
                      label="Pipe drawing"
                      value={
                        savedRecord?.isometric
                          ? `GI ${giTotal(normaliseDrawing(savedRecord.isometric)).toFixed(2)} m · MLC ${
                              mlcTotal(normaliseDrawing(savedRecord.isometric)).toFixed(2)
                            } m`
                          : "Not drawn"
                      }
                      onEdit={() => editStep(2)}
                    />
                  </>
                ) : null}
                <ReviewRow
                  label="Meter photo"
                  value={hasMeter ? "Added" : "Pending"}
                  onEdit={() => editStep(3)}
                />
                <ReviewRow
                  label="Stove photo"
                  value={hasValve ? "Added" : "Pending"}
                  onEdit={() => editStep(4)}
                />
                <ReviewRow
                  label="GAIL form"
                  value={hasForm ? "Added" : "Pending"}
                  onEdit={() => editStep(5)}
                />
              </div>

              <div className="space-y-2 rounded-2xl border border-slate-200 p-3">
                <p className="text-xs font-semibold text-slate-700">Work sign-off</p>
                {scope === "conversion_only" ? (
                  <p className="rounded-lg bg-slate-50 p-2 text-[11px] text-slate-500">
                    Meter and piping are already installed — no meter sign-off is needed.
                  </p>
                ) : savedRecord?.meter_piping_done_at ? (
                  <p className="rounded-lg bg-emerald-50 p-2 text-[11px] font-medium text-emerald-700">
                    Meter &amp; piping confirmed
                  </p>
                ) : (
                  <>
                    <Button
                      variant="secondary"
                      onClick={() => void markMeterPiping()}
                      disabled={saving || !meterReady}
                      className="w-full text-xs"
                    >
                      Mark meter &amp; piping finished
                    </Button>
                    <p className="text-[10px] text-slate-400">
                      {meterReady
                        ? "Tap once the GI/MLC piping and meter fixing are physically finished."
                        : "Fill the meter/piping details first."}
                    </p>
                  </>
                )}

                {savedRecord?.conversion_done_at ? (
                  <p className="rounded-lg bg-emerald-50 p-2 text-[11px] font-medium text-emerald-700">
                    Conversion confirmed
                  </p>
                ) : (
                  <>
                    <Button
                      onClick={() => void markConversion()}
                      disabled={saving || !convReady}
                      className="w-full text-xs"
                    >
                      Mark conversion finished
                    </Button>
                    <p className="text-[10px] text-slate-400">
                      {convReady
                        ? "Meter photo, stove photo and the signed GAIL form are all present."
                        : "Meter photo, stove photo and the signed GAIL form are needed first."}
                    </p>
                  </>
                )}
              </div>

              <BigField label="Remarks (optional)">
                <input
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  className={`${inputClass} py-3 text-base`}
                  placeholder="e.g. regulator replaced"
                />
              </BigField>

              <p className="text-center text-[11px] text-slate-400">
                The record is saved as a draft as you move through the steps.
              </p>

              {savedRecord ? (
                confirmDelete ? (
                  <div className="rounded-2xl bg-red-50 p-3">
                    <p className="text-sm font-bold text-red-800">Delete this record?</p>
                    <p className="mt-1 text-xs text-red-700">
                      All meter details, readings, piping, photos and the GAIL form for Flat{" "}
                      {flat.flat_number} will be deleted. This cannot be undone.
                    </p>
                    <div className="mt-3 flex gap-2">
                      <Button
                        variant="secondary"
                        onClick={() => setConfirmDelete(false)}
                        disabled={deleting}
                        className="flex-1"
                      >
                        Cancel
                      </Button>
                      <Button
                        variant="danger"
                        onClick={() => void deleteRecord()}
                        disabled={deleting}
                        className="flex-1"
                      >
                        {deleting ? "Deleting…" : "Yes, delete"}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <button
                    onClick={() => setConfirmDelete(true)}
                    className="w-full py-2 text-xs font-semibold text-red-600"
                  >
                    Delete this record
                  </button>
                )
              ) : null}
            </>
          ) : null}
          </fieldset>

          {step === 7 ? (
            <>
              {locked ? (
                <div className="rounded-2xl bg-amber-50 p-4">
                  <p className="text-sm font-bold text-amber-800">Record locked</p>
                  <p className="mt-1 text-xs text-amber-700">
                    Locked by {lockedByName}
                    {lockedAtLabel ? ` on ${lockedAtLabel}` : ""}. It can be viewed but not edited
                    until someone unlocks it.
                  </p>
                </div>
              ) : readyToLock ? (
                <div className="rounded-2xl bg-emerald-50 p-4">
                  <p className="text-sm font-bold text-emerald-800">Ready to lock</p>
                  <p className="mt-1 text-xs text-emerald-700">
                    All details and work sign-offs are complete. Locking keeps this record fixed
                    until someone unlocks it to edit.
                  </p>
                </div>
              ) : complete ? (
                <div className="rounded-2xl bg-amber-50 p-4">
                  <p className="text-sm font-bold text-amber-800">Work sign-off pending</p>
                  <p className="mt-1 text-xs text-amber-700">
                    {[
                      scope === "full_lmc" && !savedRecord?.meter_piping_done_at
                        ? "meter & piping"
                        : null,
                      !savedRecord?.conversion_done_at ? "conversion" : null,
                    ]
                      .filter(Boolean)
                      .join(" and ")}{" "}
                    still to confirm. Mark it on the Review step.
                  </p>
                </div>
              ) : (
                <div className="rounded-2xl bg-amber-50 p-4">
                  <p className="text-sm font-bold text-amber-800">Still pending</p>
                  <p className="mt-1 text-xs text-amber-700">{missing.join(", ")}</p>
                </div>
              )}

              <div className="rounded-2xl bg-white p-3 ring-1 ring-slate-200">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Who recorded it
                </p>
                <p className="mt-1 text-sm text-slate-800">
                  Recorded by <b>{recordedByName}</b>
                  {savedRecord?.created_at
                    ? ` · ${new Date(savedRecord.created_at).toLocaleString("en-IN", {
                        day: "2-digit",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}`
                    : ""}
                </p>
                {locked ? (
                  <p className="mt-1 text-sm text-slate-800">
                    Locked by <b>{lockedByName}</b>
                    {lockedAtLabel ? ` · ${lockedAtLabel}` : ""}
                  </p>
                ) : null}
              </div>

              {savedRecord ? <MeterHistory record={savedRecord} /> : null}

              <p className="rounded-xl bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-500">
                Unlocking logs the person and time. After an edit, the history shows exactly what
                changed, so the original and the editor are both clear.
              </p>
            </>
          ) : null}
        </div>
      </div>

      <footer className="fixed inset-x-0 bottom-0 border-t border-slate-200 bg-white px-4 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] pt-3">
        <div className="mx-auto max-w-2xl">
          {error ? (
            <p className="mb-2 rounded-lg bg-red-50 p-2 text-center text-xs font-medium text-red-700">
              {error}
            </p>
          ) : saveState === "saved" ? (
            <p className="mb-2 text-center text-xs font-semibold text-emerald-700">
              Saved — this flat will keep whatever has been entered
            </p>
          ) : null}
          <div className="flex gap-2">
            {pos > 0 ? (
              <Button
                variant="secondary"
                onClick={() => void goBack()}
                disabled={saving}
                className="px-5 py-4 text-base"
              >
                Back
              </Button>
            ) : null}
            <Button
              onClick={() => void next()}
              disabled={saving}
              className="flex-1 py-4 text-base shadow-md"
            >
              {saving
                ? "Saving…"
                : last
                  ? locked
                    ? "Unlock to edit"
                    : readyToLock
                      ? "Lock & finish"
                      : complete
                        ? "Mark sign-offs first"
                        : "Save as pending"
                  : "Next"}
            </Button>
          </div>
        </div>
      </footer>

      {scopeOpen ? (
        <div
          className="fixed inset-0 z-[80] flex items-end justify-center bg-black/40 sm:items-center"
          onClick={() => setScopeOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-t-3xl bg-white p-5 sm:rounded-3xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between">
              <p className="text-lg font-bold text-slate-900">Our work at this flat</p>
              <button
                type="button"
                onClick={() => setScopeOpen(false)}
                className="rounded-full p-2 text-slate-400 active:bg-slate-100"
                aria-label="Close"
              >
                ✕
              </button>
            </div>
            <div className="space-y-2">
              {WORK_SCOPES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => void changeScope(s.id)}
                  className={`w-full rounded-xl border-2 p-3 text-left ${
                    scope === s.id
                      ? "border-brand-600 bg-brand-50"
                      : "border-slate-200 bg-white active:bg-slate-50"
                  }`}
                >
                  <p
                    className={`text-sm font-bold ${
                      scope === s.id ? "text-brand-800" : "text-slate-800"
                    }`}
                  >
                    {s.label}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">{s.hint}</p>
                </button>
              ))}
            </div>
            <p className="mt-3 text-[10px] text-slate-400">
              Changing the scope does not delete any details already entered.
            </p>
          </div>
        </div>
      ) : null}

      {scanOpen ? (
        <DocumentScanner
          title={`Scan GAIL form · ${flat.flat_number}`}
          onClose={() => setScanOpen(false)}
          onDone={({ blob, url }) => {
            setFormScan({ blob, url });
            setRemoved((r) => ({ ...r, form: false }));
            setScanOpen(false);
            setPos(Math.max(0, flow.indexOf(6)));
            scrollTop();
          }}
        />
      ) : null}

      {isoOpen ? (
        <IsometricEditor
          siteName={siteName}
          flat={flat}
          record={savedRecord}
          profileId={profileId}
          workDate={workDate}
          onClose={() => setIsoOpen(false)}
          onSaved={(row) => {
            setSavedRecord(row);
            if (row.gi_pipe_length_m != null) setGiPipe(row.gi_pipe_length_m);
            if (row.mlc_pipe_length_m != null) setMlcPipe(row.mlc_pipe_length_m);
          }}
        />
      ) : null}
    </div>
  );
}

function BigField({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div>
      <p className="mb-2 text-sm font-bold text-slate-800">{label}</p>
      {children}
      {hint ? <p className="mt-1.5 text-xs text-slate-400">{hint}</p> : null}
    </div>
  );
}

function ReviewRow({
  label,
  value,
  onEdit,
}: {
  label: string;
  value: string;
  onEdit: () => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-slate-100 p-3 last:border-0">
      <div className="min-w-0">
        <p className="text-[11px] font-medium text-slate-400">{label}</p>
        <p className="text-sm font-semibold text-slate-800">{value}</p>
      </div>
      <button
        onClick={onEdit}
        className="shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-brand-700 active:bg-brand-50"
      >
        Edit
      </button>
    </div>
  );
}

function PhotoStep({
  label,
  hint,
  preview,
  removeLabel,
  onPick,
  onRemove,
}: {
  label: string;
  hint: string;
  preview: string | null;
  removeLabel: string;
  onPick: (p: LocalPhoto) => void;
  onRemove: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const handleFile = async (file: File | null | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const blob = await compressImage(file);
      onPick({ blob, url: URL.createObjectURL(blob) });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read that photo.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex min-h-[36vh] items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed border-slate-300 bg-white">
        {preview ? (
          <img src={preview} alt={label} className="max-h-[42vh] w-full object-contain" />
        ) : busy ? (
          <p className="text-sm text-slate-400">Preparing photo…</p>
        ) : (
          <div className="p-6 text-center">
            <p className="text-sm font-semibold text-slate-700">{label}</p>
            <p className="mt-1 text-xs text-slate-400">{hint}</p>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2">
        <Button
          onClick={() => cameraRef.current?.click()}
          disabled={busy}
          className="py-4 text-base"
        >
          Take photo
        </Button>
        <Button
          variant="secondary"
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          className="py-4 text-base"
        >
          Choose gallery
        </Button>
      </div>

      {preview ? (
        <button
          onClick={onRemove}
          className="w-full py-2 text-xs font-semibold text-red-600"
        >
          {removeLabel}
        </button>
      ) : null}

      {error ? <p className="text-sm text-red-600">{error}</p> : null}

      <input
        ref={cameraRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => {
          void handleFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          void handleFile(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
    </div>
  );
}
