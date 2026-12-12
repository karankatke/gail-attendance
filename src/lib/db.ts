import { requireClient } from "./supabase";
import type { IsometricDrawing } from "./isometric";
import type {
  Attendance,
  AttendanceStatus,
  ConnectionType,
  DayAttendanceRow,
  LoginEntry,
  MeterEdit,
  MeterRecord,
  MeterSide,
  MeterStatus,
  Profile,
  PublicRole,
  PublicWorker,
  SiteFlat,
  WorkScope,
} from "./types";

export interface AttendanceInput {
  worker_id: string;
  work_date: string;
  location_id: string | null;
  role_id: string | null;
  status: AttendanceStatus;
  hours: number | null;
  note: string | null;
  marked_by: string | null;
}

/** Insert or update the single attendance row for a worker+date. */
export async function saveAttendance(input: AttendanceInput): Promise<Attendance | null> {
  const client = requireClient();
  const { data, error } = await client
    .from("attendance")
    .upsert(input, { onConflict: "worker_id,work_date" })
    .select("*")
    .single();
  if (error) throw error;
  return data as Attendance;
}

export async function deleteAttendance(id: string): Promise<void> {
  const client = requireClient();
  const { error } = await client.from("attendance").delete().eq("id", id);
  if (error) throw error;
}

export async function insertRow<T extends Record<string, unknown>>(table: string, row: T) {
  const client = requireClient();
  const { error } = await client.from(table).insert(row);
  if (error) throw error;
}

export async function updateRow(table: string, id: string, patch: Record<string, unknown>) {
  const client = requireClient();
  const { error } = await client.from(table).update(patch).eq("id", id);
  if (error) throw error;
}

export async function removeRow(table: string, id: string) {
  const client = requireClient();
  const { error } = await client.from(table).delete().eq("id", id);
  if (error) throw error;
}

/* ------------------------------------------------------------------ */
/* Auth / enrollment                                                   */
/* ------------------------------------------------------------------ */

export async function fetchLoginDirectory(): Promise<LoginEntry[]> {
  const client = requireClient();
  const { data, error } = await client.rpc("login_directory");
  if (error) throw error;
  return (data ?? []) as LoginEntry[];
}

export async function requestAccess(profileId: string): Promise<void> {
  const client = requireClient();
  const { error } = await client.rpc("request_access", { p_profile_id: profileId });
  if (error) throw error;
}

export async function approveAccess(profileId: string): Promise<void> {
  const client = requireClient();
  const { error } = await client.rpc("approve_access", { p_profile_id: profileId });
  if (error) throw error;
}

export async function rejectAccess(profileId: string): Promise<void> {
  const client = requireClient();
  const { error } = await client.rpc("reject_access", { p_profile_id: profileId });
  if (error) throw error;
}

export async function fetchPublicWorkers(): Promise<PublicWorker[]> {
  const client = requireClient();
  const { data, error } = await client.rpc("public_workers");
  if (error) throw error;
  return (data ?? []) as PublicWorker[];
}

/**
 * Best-effort team map: which supervisor each worker belongs to, inferred from
 * who marks their attendance most often. Ties go to the most recent marker.
 * Returns worker_id -> supervisor profile id.
 */
export async function fetchWorkerSupervisors(
  supervisorIds: string[],
  days = 180,
): Promise<Record<string, string>> {
  if (supervisorIds.length === 0) return {};
  const client = requireClient();
  const since = new Date();
  since.setDate(since.getDate() - days);
  const sinceISO = since.toISOString().slice(0, 10);

  const { data, error } = await client
    .from("attendance")
    .select("worker_id, marked_by, work_date")
    .gte("work_date", sinceISO)
    .not("marked_by", "is", null);
  if (error) throw error;

  const allowed = new Set(supervisorIds);
  const tally = new Map<string, Map<string, { count: number; latest: string }>>();

  for (const row of (data ?? []) as { worker_id: string; marked_by: string; work_date: string }[]) {
    if (!allowed.has(row.marked_by)) continue;
    let perWorker = tally.get(row.worker_id);
    if (!perWorker) {
      perWorker = new Map();
      tally.set(row.worker_id, perWorker);
    }
    const stat = perWorker.get(row.marked_by) ?? { count: 0, latest: "" };
    stat.count += 1;
    if (row.work_date > stat.latest) stat.latest = row.work_date;
    perWorker.set(row.marked_by, stat);
  }

  const out: Record<string, string> = {};
  for (const [workerId, perWorker] of tally) {
    let bestId: string | null = null;
    let best = { count: -1, latest: "" };
    for (const [profileId, stat] of perWorker) {
      if (stat.count > best.count || (stat.count === best.count && stat.latest > best.latest)) {
        best = stat;
        bestId = profileId;
      }
    }
    if (bestId) out[workerId] = bestId;
  }
  return out;
}

export async function fetchPublicRoles(): Promise<PublicRole[]> {
  const client = requireClient();
  const { data, error } = await client.rpc("public_roles");
  if (error) throw error;
  return (data ?? []) as PublicRole[];
}

export async function fetchDayAttendance(date: string): Promise<DayAttendanceRow[]> {
  const client = requireClient();
  const { data, error } = await client.rpc("day_attendance", { p_date: date });
  if (error) throw error;
  return (data ?? []) as DayAttendanceRow[];
}

export interface WorkerAttendanceDay {
  work_date: string;
  status: AttendanceStatus;
  location_id: string | null;
  note: string | null;
}

/** Attendance history for one worker (owner-only Reports view). */
export async function fetchWorkerAttendance(
  workerId: string,
  from: string,
  to: string,
): Promise<WorkerAttendanceDay[]> {
  const client = requireClient();
  const { data, error } = await client
    .from("attendance")
    .select("work_date,status,location_id,note")
    .eq("worker_id", workerId)
    .gte("work_date", from)
    .lte("work_date", to)
    .order("work_date");
  if (error) throw error;
  return (data ?? []) as WorkerAttendanceDay[];
}

/** Supervisor adds a worker (name + role only; the owner sets the rate later). */
export async function addWorker(name: string, roleId: string | null): Promise<void> {
  const client = requireClient();
  const { error } = await client.rpc("add_worker", { p_name: name, p_role_id: roleId });
  if (error) throw error;
}

export async function touchSeen(): Promise<void> {
  const client = requireClient();
  await client.rpc("touch_seen");
}

/** Read the signed-in user's own profile row (allowed by `profiles_self_read`). */
export async function fetchMyProfile(userId: string): Promise<Profile | null> {
  const client = requireClient();
  const { data, error } = await client
    .from("profiles")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw error;
  return (data as Profile) ?? null;
}

/**
 * Claim an approved supervisor profile: creates the auth user with the chosen
 * PIN and links it. Runs on the `enroll` Edge Function (service role).
 */
export async function enroll(profileId: string, pin: string): Promise<{ email: string }> {
  const client = requireClient();
  const { data, error } = await client.functions.invoke("enroll", {
    body: { profile_id: profileId, pin },
  });
  if (error) throw error;
  const payload = data as { ok?: boolean; email?: string; error?: string } | null;
  if (!payload || payload.ok !== true || !payload.email) {
    throw new Error(payload?.error ?? "Enrollment failed");
  }
  return { email: payload.email };
}

/* ------------------------------------------------------------------ */
/* Meter details                                                       */
/* ------------------------------------------------------------------ */

/** Insert or update the single meter record for a flat. */
export async function saveMeterRecord(input: {
  site_flat_id: string;
  location_id: string;
  meter_reading: string | null;
  initial_meter_reading: number | null;
  meter_make: string | null;
  meter_side: MeterSide | null;
  gi_pipe_length_m: number | null;
  mlc_pipe_length_m: number | null;
  work_date: string;
  remarks: string | null;
  meter_photo_path: string | null;
  valve_photo_path: string | null;
  form_photo_path: string | null;
  status: MeterStatus;
  created_by_profile_id: string | null;
  updated_by_profile_id: string | null;
  locked_by_profile_id?: string | null;
  locked_at?: string | null;
  edit_history?: MeterEdit[];
  meter_piping_done_at?: string | null;
  conversion_done_at?: string | null;
}): Promise<MeterRecord | null> {
  const client = requireClient();
  const payload: Record<string, unknown> = { ...input };
  for (const key of Object.keys(payload)) {
    if (payload[key] === undefined) delete payload[key];
  }
  const { data, error } = await client
    .from("meter_records")
    .upsert(payload as typeof input, { onConflict: "site_flat_id" })
    .select("*")
    .single();
  if (error) throw error;
  return data as MeterRecord;
}

/**
 * Save the isometric route. Upserts only the drawing and the two synced
 * totals, so a record that already has photos or dates keeps them.
 */
export async function saveIsometricDrawing(input: {
  site_flat_id: string;
  location_id: string;
  isometric: IsometricDrawing;
  gi_pipe_length_m: number | null;
  mlc_pipe_length_m: number | null;
  work_date: string;
  updated_by_profile_id: string;
  edit_history?: MeterEdit[];
  created_by_profile_id?: string | null;
}): Promise<MeterRecord | null> {
  const client = requireClient();
  const {
    site_flat_id,
    location_id,
    isometric,
    gi_pipe_length_m,
    mlc_pipe_length_m,
    work_date,
    updated_by_profile_id,
    edit_history,
    created_by_profile_id,
  } = input;
  const patch: Record<string, unknown> = {
    site_flat_id,
    location_id,
    isometric,
    work_date,
    updated_by_profile_id,
  };
  if (gi_pipe_length_m != null) patch.gi_pipe_length_m = gi_pipe_length_m;
  if (mlc_pipe_length_m != null) patch.mlc_pipe_length_m = mlc_pipe_length_m;
  if (edit_history) patch.edit_history = edit_history;
  if (created_by_profile_id !== undefined) patch.created_by_profile_id = created_by_profile_id;

  const { data, error } = await client
    .from("meter_records")
    .upsert(patch, { onConflict: "site_flat_id" })
    .select("*")
    .single();
  if (error) throw error;
  return data as MeterRecord;
}

/** Lock or unlock a finished record, keeping the edit trail. */
export async function setMeterLock(
  recordId: string,
  patch: {
    locked_by_profile_id: string | null;
    locked_at: string | null;
    edit_history: MeterEdit[];
  },
): Promise<MeterRecord> {
  const client = requireClient();
  const { data, error } = await client
    .from("meter_records")
    .update(patch)
    .eq("id", recordId)
    .select("*")
    .single();
  if (error) throw error;
  return data as MeterRecord;
}

/** Record or clear the physical work sign-offs without touching the paperwork. */
export async function setMeterCheckpoints(
  recordId: string,
  patch: {
    meter_piping_done_at?: string | null;
    conversion_done_at?: string | null;
    updated_by_profile_id?: string;
  },
): Promise<MeterRecord> {
  const client = requireClient();
  const { data, error } = await client
    .from("meter_records")
    .update(patch)
    .eq("id", recordId)
    .select("*")
    .single();
  if (error) throw error;
  return data as MeterRecord;
}

/** Supervisors/owners tag a flat's scope, including imported flats. */
export async function setFlatWorkScope(flatId: string, scope: WorkScope): Promise<void> {
  const client = requireClient();
  const { error } = await client.rpc("set_flat_work_scope", {
    p_flat_id: flatId,
    p_scope: scope,
  });
  if (error) throw error;
}

/** Supervisor adds a flat that isn't in the imported list. */
export async function addSiteFlat(input: {
  location_id: string;
  flat_number: string;
  flat_key: string;
  tower: string | null;
  floor: number | null;
  bp_number: string | null;
  consumer_name?: string | null;
  connection_type?: ConnectionType | null;
  work_scope?: WorkScope;
  created_by_profile_id: string;
}): Promise<SiteFlat | null> {
  const client = requireClient();
  const { data, error } = await client
    .from("site_flats")
    .insert({ ...input, source: "manual" })
    .select("*")
    .single();
  if (error) throw error;
  return data as SiteFlat;
}

export async function updateSiteFlat(
  id: string,
  input: {
    flat_number: string;
    flat_key: string;
    tower: string | null;
    floor: number | null;
    bp_number: string | null;
    consumer_name: string | null;
    connection_type?: ConnectionType | null;
    work_scope?: WorkScope;
  },
): Promise<void> {
  const client = requireClient();
  const { data, error } = await client.from("site_flats").update(input).eq("id", id).select("id");
  if (error) throw error;
  if (!data || data.length === 0) {
    throw new Error("The flat was not updated — the database blocked it. Ask the owner to apply the supervisor edit policy.");
  }
}

export async function deleteSiteFlat(id: string): Promise<void> {
  const client = requireClient();
  const { data, error } = await client.from("site_flats").delete().eq("id", id).select("id");
  if (error) throw error;
  if (!data || data.length === 0) {
    throw new Error("The flat was not deleted — the database blocked it. Ask the owner to apply the supervisor delete policy.");
  }
}
