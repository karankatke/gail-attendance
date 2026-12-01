import { giTotal, mlcTotal, normaliseDrawing } from "./isometric";
import type {
  MeterChange,
  MeterEdit,
  MeterEditAction,
  MeterRecord,
} from "./types";

const MAX_HISTORY = 100;

function uid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `edit-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function normaliseChange(raw: unknown): MeterChange | null {
  if (!raw || typeof raw !== "object") return null;
  const change = raw as Partial<MeterChange>;
  if (typeof change.field !== "string") return null;
  return {
    field: change.field,
    label: typeof change.label === "string" ? change.label : change.field,
    from: typeof change.from === "string" ? change.from : "—",
    to: typeof change.to === "string" ? change.to : "—",
  };
}

/** Anything stored in edit_history, made safe for display. */
export function meterHistory(rec: Partial<MeterRecord> | null | undefined): MeterEdit[] {
  const raw = rec?.edit_history;
  if (!Array.isArray(raw)) return [];
  return raw
    .flatMap((item) => {
      if (!item || typeof item !== "object") return [];
      const edit = item as Partial<MeterEdit>;
      if (
        typeof edit.at !== "string" ||
        (edit.action !== "created" &&
          edit.action !== "locked" &&
          edit.action !== "unlocked" &&
          edit.action !== "edited")
      ) {
        return [];
      }
      return [
        {
          id: typeof edit.id === "string" ? edit.id : `edit-${edit.at}`,
          at: edit.at,
          by: typeof edit.by === "string" ? edit.by : "",
          by_name: typeof edit.by_name === "string" ? edit.by_name : "",
          action: edit.action,
          changes: Array.isArray(edit.changes)
            ? edit.changes
                .map(normaliseChange)
                .filter((c): c is MeterChange => c != null)
            : [],
          note: typeof edit.note === "string" ? edit.note : null,
        },
      ];
    })
    .slice(-MAX_HISTORY);
}

export function newMeterEdit(
  profileId: string,
  profileName: string,
  action: MeterEditAction,
  changes: MeterChange[] = [],
  note: string | null = null,
): MeterEdit {
  return {
    id: uid(),
    at: new Date().toISOString(),
    by: profileId,
    by_name: profileName,
    action,
    changes,
    note,
  };
}

export function appendMeterEdit(
  rec: Partial<MeterRecord> | null | undefined,
  edit: MeterEdit,
): MeterEdit[] {
  return [...meterHistory(rec), edit].slice(-MAX_HISTORY);
}

export function isMeterLocked(rec: Partial<MeterRecord> | null | undefined): boolean {
  return rec?.locked_at != null;
}

/** True once a record has ever been locked, even if it is unlocked now. */
export function wasMeterLocked(rec: Partial<MeterRecord> | null | undefined): boolean {
  return isMeterLocked(rec) || meterHistory(rec).some((e) => e.action === "locked");
}

function text(value: unknown): string {
  return value == null || value === "" ? "—" : String(value);
}

function metres(value: unknown): string {
  const n = Number(value);
  return value == null || value === "" || !Number.isFinite(n) ? "—" : `${n.toFixed(2)} m`;
}

/** Field-level difference between the saved record and the new values. */
export function meterChanges(
  before: Partial<MeterRecord> | null | undefined,
  after: Partial<MeterRecord> | null | undefined,
): MeterChange[] {
  const out: MeterChange[] = [];
  const push = (field: string, label: string, from: string, to: string) => {
    if (from !== to) out.push({ field, label, from, to });
  };

  push("meter_reading", "Meter number", text(before?.meter_reading), text(after?.meter_reading));
  push(
    "initial_meter_reading",
    "Initial reading",
    text(before?.initial_meter_reading),
    text(after?.initial_meter_reading),
  );
  push("meter_make", "Meter make", text(before?.meter_make), text(after?.meter_make));
  push("meter_side", "LHS/RHS", text(before?.meter_side), text(after?.meter_side));
  push("gi_pipe_length_m", "GI piping", metres(before?.gi_pipe_length_m), metres(after?.gi_pipe_length_m));
  push(
    "mlc_pipe_length_m",
    "MLC piping",
    metres(before?.mlc_pipe_length_m),
    metres(after?.mlc_pipe_length_m),
  );
  push("work_date", "Work date", text(before?.work_date), text(after?.work_date));
  push("remarks", "Remarks", text(before?.remarks), text(after?.remarks));

  const photo = (
    field: "meter_photo_path" | "valve_photo_path" | "form_photo_path",
    label: string,
  ) => {
    const from = before?.[field] ?? null;
    const to = after?.[field] ?? null;
    if (from === to) return;
    if (!from && to) push(field, label, "—", "Added");
    else if (from && !to) push(field, label, "Added", "Removed");
    else push(field, label, "Saved", "Replaced");
  };
  photo("meter_photo_path", "Meter photo");
  photo("valve_photo_path", "Stove photo");
  photo("form_photo_path", "GAIL form");

  const beforeDrawing = before?.isometric ? JSON.stringify(before.isometric) : "";
  const afterDrawing = after?.isometric ? JSON.stringify(after.isometric) : "";
  if (beforeDrawing !== afterDrawing) {
    if (!beforeDrawing && afterDrawing) {
      push("isometric", "Pipe drawing", "—", "Added");
    } else if (beforeDrawing && !afterDrawing) {
      push("isometric", "Pipe drawing", "Added", "Removed");
    } else {
      const drawing = after?.isometric ? normaliseDrawing(after.isometric) : null;
      push(
        "isometric",
        "Pipe drawing",
        "Saved",
        drawing
          ? `Updated (GI ${giTotal(drawing).toFixed(2)} m, MLC ${mlcTotal(drawing).toFixed(2)} m)`
          : "Updated",
      );
    }
  }

  return out;
}
