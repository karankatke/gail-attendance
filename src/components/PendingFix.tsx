import { useRef, useState } from "react";
import { Button, Field, Modal, inputClass } from "./ui";
import { DocumentScanner } from "./DocumentScanner";
import { LengthInput } from "./LengthInput";
import { saveMeterRecord, setMeterCheckpoints } from "../lib/db";
import { todayISO } from "../lib/dates";
import {
  compressImage,
  conversionReady,
  meterPipingReady,
  missingMeterFields,
  uploadMeterPhoto,
} from "../lib/meters";
import { workScopeHint, workScopeLabel, workStateBadge, workStateLabel } from "../lib/work";
import type { MeterRecord, MeterSide, SiteFlat } from "../lib/types";

type LocalPhoto = { blob: Blob; url: string };

const MAKES = ["Greco Gas Meter", "Itron", "Elster"];

function parseNumber(value: string): number | null {
  const t = value.trim().replace(/\s+/g, "").replace(",", ".");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

/**
 * Fixes only the fields a started record is still missing.
 * Every save writes to `meter_records`, so the flat updates on Meter,
 * owner Meters and anywhere else the record is shown.
 */
export function PendingFix({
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
  const scope = flat.work_scope ?? "full_lmc";
  const missing = missingMeterFields(record, scope);

  const [reading, setReading] = useState(record?.meter_reading ?? "");
  const [initialReading, setInitialReading] = useState(
    record?.initial_meter_reading != null ? String(record.initial_meter_reading) : "",
  );
  const [make, setMake] = useState(record?.meter_make ?? "");
  const [side, setSide] = useState<MeterSide | null>(record?.meter_side ?? null);
  const [giPipe, setGiPipe] = useState<number | null>(
    record?.gi_pipe_length_m != null && record.gi_pipe_length_m > 0
      ? record.gi_pipe_length_m
      : null,
  );
  const [mlcPipe, setMlcPipe] = useState<number | null>(
    record?.mlc_pipe_length_m != null && record.mlc_pipe_length_m > 0
      ? record.mlc_pipe_length_m
      : null,
  );

  const [meter, setMeter] = useState<LocalPhoto | null>(null);
  const [valve, setValve] = useState<LocalPhoto | null>(null);
  const [formScan, setFormScan] = useState<LocalPhoto | null>(null);
  const [scanOpen, setScanOpen] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<MeterRecord | null>(record);

  const initialNum = parseNumber(initialReading);

  const dirty =
    (missing.includes("Meter number") && reading.trim() !== "") ||
    (missing.includes("Initial reading") && initialReading.trim() !== "") ||
    (missing.includes("Meter make") && make.trim() !== "") ||
    (missing.includes("LHS/RHS") && side != null) ||
    (missing.includes("GI piping") && giPipe != null && giPipe > 0) ||
    (missing.includes("MLC piping") && mlcPipe != null && mlcPipe > 0) ||
    (missing.includes("Meter photo") && !!meter) ||
    (missing.includes("Stove photo") && !!valve) ||
    (missing.includes("GAIL form") && !!formScan);

  /** Upload new files and save the record. Returns the saved row. */
  const persistValues = async (): Promise<MeterRecord | null> => {
    if (!dirty) return record;
    if (initialReading.trim() !== "" && initialNum == null) {
      setError("Initial meter reading must be a number.");
      return null;
    }
    if (giPipe === 0 || mlcPipe === 0) {
      setError("GI and MLC piping must be more than 0, or left blank until measured.");
      return null;
    }

    setSaving(true);
    setError(null);
    try {
      const meterPath = meter
        ? await uploadMeterPhoto(flat.location_id, flat.id, "meter", meter.blob)
        : record?.meter_photo_path ?? null;
      const valvePath = valve
        ? await uploadMeterPhoto(flat.location_id, flat.id, "valve", valve.blob)
        : record?.valve_photo_path ?? null;
      const formPath = formScan
        ? await uploadMeterPhoto(flat.location_id, flat.id, "form", formScan.blob)
        : record?.form_photo_path ?? null;

      const values = {
        meter_reading: reading.trim() || null,
        initial_meter_reading: initialNum,
        meter_make: make.trim() || null,
        meter_side: side,
        gi_pipe_length_m: giPipe,
        mlc_pipe_length_m: mlcPipe,
        meter_photo_path: meterPath,
        valve_photo_path: valvePath,
        form_photo_path: formPath,
      };
      const complete = missingMeterFields(values, scope).length === 0;

      return await saveMeterRecord({
        site_flat_id: flat.id,
        location_id: flat.location_id,
        ...values,
        work_date: record?.work_date ?? todayISO(),
        remarks: record?.remarks ?? null,
        status: complete ? "done" : "draft",
        created_by_profile_id: record?.created_by_profile_id ?? profileId,
        updated_by_profile_id: profileId,
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the pending details.");
      return null;
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    if (saving) return;
    if (!dirty) {
      setError("Add at least one pending detail before saving.");
      return;
    }
    const row = await persistValues();
    if (row) onSaved();
  };

  const markCheckpoint = async (kind: "meter" | "conversion") => {
    if (saving) return;
    const row = await persistValues();
    if (!row) {
      if (!dirty) setError("Add at least one pending detail before saving.");
      return;
    }
    if (kind === "meter" && !meterPipingReady(row)) {
      setError(
        "Meter number, reading, make, side, GI/MLC lengths and the meter photo are needed first.",
      );
      return;
    }
    if (kind === "conversion" && !conversionReady(row)) {
      setError("Meter photo, stove photo and the signed GAIL form are all needed first.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await setMeterCheckpoints(row.id, {
        ...(kind === "meter"
          ? { meter_piping_done_at: new Date().toISOString() }
          : { conversion_done_at: new Date().toISOString() }),
        updated_by_profile_id: profileId,
      });
      setSaved(updated);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the sign-off.");
    } finally {
      setSaving(false);
    }
  };

  const stillAfter = missingMeterFields(
    {
      meter_reading: reading.trim() || null,
      initial_meter_reading: initialNum,
      meter_make: make.trim() || null,
      meter_side: side,
      gi_pipe_length_m: giPipe,
      mlc_pipe_length_m: mlcPipe,
      meter_photo_path: meter ? "set" : record?.meter_photo_path ?? null,
      valve_photo_path: valve ? "set" : record?.valve_photo_path ?? null,
      form_photo_path: formScan ? "set" : record?.form_photo_path ?? null,
    },
    scope,
  );

  const current: Partial<MeterRecord> = {
    ...(record ?? {}),
    meter_reading: reading.trim() || null,
    initial_meter_reading: initialNum,
    meter_make: make.trim() || null,
    meter_side: side,
    gi_pipe_length_m: giPipe,
    mlc_pipe_length_m: mlcPipe,
    meter_photo_path: meter ? "set" : record?.meter_photo_path ?? null,
    valve_photo_path: valve ? "set" : record?.valve_photo_path ?? null,
    form_photo_path: formScan ? "set" : record?.form_photo_path ?? null,
  };
  const meterReady = meterPipingReady(current);
  const convReady = conversionReady(current);

  return (
    <Modal title={`Flat ${flat.flat_number} · pending`} onClose={onClose} wide>
      <div className="space-y-4">
        <div className="rounded-xl bg-slate-50 p-3">
          <p className="text-sm font-semibold text-slate-900">
            {siteName} · {flat.flat_number}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {flat.consumer_name ?? "—"} · BP {flat.bp_number ?? "—"}
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${workStateBadge(
                scope,
                saved,
              )}`}
            >
              {workStateLabel(scope, saved)}
            </span>
            <span className="text-[10px] font-semibold text-slate-500">
              {workScopeLabel(scope)}
            </span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500">{workScopeHint(scope)}</p>
          <p className="mt-1 text-xs font-medium text-amber-700">
            {stillAfter.length} document item{stillAfter.length === 1 ? "" : "s"} still to add
          </p>
        </div>

        <div className="space-y-2 rounded-2xl border border-slate-200 p-3">
          <p className="text-xs font-semibold text-slate-700">Work sign-off</p>
          {scope === "conversion_only" ? (
            <p className="rounded-lg bg-slate-50 p-2 text-[11px] text-slate-500">
              Meter and piping are already installed — no meter sign-off is needed here.
            </p>
          ) : saved?.meter_piping_done_at ? (
            <p className="rounded-lg bg-emerald-50 p-2 text-[11px] font-medium text-emerald-700">
              Meter &amp; piping confirmed ·{" "}
              {new Date(saved.meter_piping_done_at).toLocaleDateString("en-IN", {
                day: "2-digit",
                month: "short",
              })}
            </p>
          ) : (
            <>
              <Button
                variant="secondary"
                onClick={() => void markCheckpoint("meter")}
                disabled={saving || !meterReady}
                className="w-full text-xs"
              >
                Mark meter &amp; piping finished
              </Button>
              <p className="text-[10px] text-slate-400">
                {meterReady
                  ? "Tap when the GI/MLC piping and meter fixing are physically finished."
                  : "Fill the meter/piping details first."}
              </p>
            </>
          )}

          {saved?.conversion_done_at ? (
            <p className="rounded-lg bg-emerald-50 p-2 text-[11px] font-medium text-emerald-700">
              Conversion confirmed ·{" "}
              {new Date(saved.conversion_done_at).toLocaleDateString("en-IN", {
                day: "2-digit",
                month: "short",
              })}
            </p>
          ) : (
            <>
              <Button
                onClick={() => void markCheckpoint("conversion")}
                disabled={saving || !convReady}
                className="w-full text-xs"
              >
                Mark conversion finished
              </Button>
              <p className="text-[10px] text-slate-400">
                {convReady
                  ? "Needs meter photo, stove photo and the signed GAIL form."
                  : "All three files — meter photo, stove photo and GAIL form — are needed first."}
              </p>
            </>
          )}
        </div>

        {missing.includes("Meter number") ? (
          <Field label="Meter number" hint="Exactly as printed on the meter.">
            <input
              value={reading}
              onChange={(e) => setReading(e.target.value)}
              className={`${inputClass} py-3 text-lg font-semibold`}
              placeholder="e.g. 2026802473"
            />
          </Field>
        ) : null}

        {missing.includes("Initial reading") ? (
          <Field label="Initial meter reading">
            <input
              inputMode="decimal"
              value={initialReading}
              onChange={(e) => setInitialReading(e.target.value)}
              className={`${inputClass} py-3 text-lg font-semibold`}
              placeholder="e.g. 3"
            />
          </Field>
        ) : null}

        {missing.includes("Meter make") ? (
          <Field label="Meter make">
            <div className="mb-2 grid grid-cols-2 gap-2">
              {MAKES.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setMake(m)}
                  className={`rounded-xl border-2 px-2 py-2.5 text-sm font-semibold ${
                    make === m
                      ? "border-brand-600 bg-brand-50 text-brand-700"
                      : "border-slate-200 bg-white text-slate-600 active:bg-slate-50"
                  }`}
                >
                  {m}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  if (MAKES.includes(make)) setMake("");
                }}
                className={`rounded-xl border-2 px-2 py-2.5 text-sm font-semibold ${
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
              className={`${inputClass} py-2.5`}
              placeholder="Or type the make"
            />
          </Field>
        ) : null}

        {missing.includes("LHS/RHS") ? (
          <Field label="Meter side">
            <div className="grid grid-cols-2 gap-3">
              {(["LHS", "RHS"] as MeterSide[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setSide(s)}
                  className={`rounded-xl border-2 py-5 text-xl font-bold ${
                    side === s
                      ? "border-brand-600 bg-brand-50 text-brand-700"
                      : "border-slate-200 bg-white text-slate-600 active:bg-slate-50"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </Field>
        ) : null}

        {missing.includes("GI piping") ? (
          <LengthInput
            label="GI piping"
            value={giPipe}
            onChange={setGiPipe}
            hint="Enter feet and inches, or switch to metres."
          />
        ) : null}

        {missing.includes("MLC piping") ? (
          <LengthInput
            label="MLC piping"
            value={mlcPipe}
            onChange={setMlcPipe}
            hint="Enter feet and inches, or switch to metres."
          />
        ) : null}

        {missing.includes("Meter photo") ? (
          <PhotoInput
            label="Meter photo"
            hint="Make sure the meter number and make are readable."
            preview={meter?.url ?? null}
            onPick={setMeter}
          />
        ) : null}

        {missing.includes("Stove photo") ? (
          <PhotoInput
            label="Stove photo (on)"
            hint="Show the stove on with the flame visible."
            preview={valve?.url ?? null}
            onPick={setValve}
          />
        ) : null}

        {missing.includes("GAIL form") ? (
          <div className="rounded-2xl border border-slate-200 p-3">
            <p className="text-xs font-semibold text-slate-700">GAIL form</p>
            <p className="mt-0.5 text-[11px] text-slate-400">
              Scan the filled and signed form.
            </p>
            <div className="mt-2 flex min-h-24 items-center justify-center overflow-hidden rounded-xl bg-slate-50">
              {formScan ? (
                <img
                  src={formScan.url}
                  alt="GAIL form"
                  className="max-h-56 w-full object-contain"
                />
              ) : (
                <span className="text-xs text-slate-400">No scan yet</span>
              )}
            </div>
            <Button
              variant="secondary"
              onClick={() => setScanOpen(true)}
              className="mt-2 w-full py-3"
            >
              {formScan ? "Rescan the GAIL form" : "Scan the GAIL form"}
            </Button>
          </div>
        ) : null}

        <div className="rounded-xl bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-500">
          {stillAfter.length === 0
            ? "Everything needed for this flat will be complete when you save."
            : `After saving, ${stillAfter.length} item${
                stillAfter.length === 1 ? "" : "s"
              } will still be pending: ${stillAfter.join(", ")}.`}
        </div>

        {error ? <p className="text-sm text-red-600">{error}</p> : null}

        <Button onClick={() => void save()} disabled={saving || !dirty} className="w-full py-3.5">
          {saving ? "Saving…" : "Save pending details"}
        </Button>

        {saved && saved !== record ? (
          <Button variant="secondary" onClick={onSaved} className="w-full py-3">
            Done
          </Button>
        ) : null}
      </div>

      {scanOpen ? (
        <DocumentScanner
          title={`Scan GAIL form · ${flat.flat_number}`}
          onClose={() => setScanOpen(false)}
          onDone={({ blob, url }) => {
            setFormScan({ blob, url });
            setScanOpen(false);
          }}
        />
      ) : null}
    </Modal>
  );
}

function PhotoInput({
  label,
  hint,
  preview,
  onPick,
}: {
  label: string;
  hint: string;
  preview: string | null;
  onPick: (photo: LocalPhoto) => void;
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
    <div className="rounded-2xl border border-slate-200 p-3">
      <p className="text-xs font-semibold text-slate-700">{label}</p>
      <p className="mt-0.5 text-[11px] text-slate-400">{hint}</p>
      <div className="mt-2 flex min-h-28 items-center justify-center overflow-hidden rounded-xl bg-slate-50">
        {preview ? (
          <img src={preview} alt={label} className="max-h-60 w-full object-contain" />
        ) : busy ? (
          <span className="text-xs text-slate-400">Preparing photo…</span>
        ) : (
          <span className="text-xs text-slate-400">No photo yet</span>
        )}
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <Button
          variant="secondary"
          onClick={() => cameraRef.current?.click()}
          disabled={busy}
          className="py-3 text-sm"
        >
          Take photo
        </Button>
        <Button
          variant="secondary"
          onClick={() => fileRef.current?.click()}
          disabled={busy}
          className="py-3 text-sm"
        >
          Choose gallery
        </Button>
      </div>
      {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : null}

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
