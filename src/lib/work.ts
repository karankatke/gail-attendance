import { missingMeterFields } from "./meters";
import type { MeterRecord, WorkScope } from "./types";

export const WORK_SCOPES: {
  id: WorkScope;
  label: string;
  hint: string;
}[] = [
  {
    id: "full_lmc",
    label: "Full LMC",
    hint: "GI/MLC piping in the utility and kitchen, meter fixing, then conversion.",
  },
  {
    id: "conversion_only",
    label: "Conversion only",
    hint: "GI/MLC and the meter are already installed. Only connect, turn the gas on, take the photo and get the GAIL form signed.",
  },
];

export function workScopeLabel(scope: WorkScope | null | undefined): string {
  return WORK_SCOPES.find((s) => s.id === scope)?.label ?? "Full LMC";
}

export function workScopeHint(scope: WorkScope | null | undefined): string {
  return WORK_SCOPES.find((s) => s.id === scope)?.hint ?? WORK_SCOPES[0].hint;
}

export type WorkState =
  | "meter_pending"
  | "conversion_pending"
  | "conversion_only_pending"
  | "done";

/** Work state, deliberately independent of paperwork completeness. */
export function workState(
  scope: WorkScope | null | undefined,
  rec: Pick<MeterRecord, "meter_piping_done_at" | "conversion_done_at"> | null | undefined,
): WorkState {
  if (rec?.conversion_done_at) return "done";
  if ((scope ?? "full_lmc") === "conversion_only") return "conversion_only_pending";
  if (rec?.meter_piping_done_at) return "conversion_pending";
  return "meter_pending";
}

export function workStateLabel(
  scope: WorkScope | null | undefined,
  rec: Pick<MeterRecord, "meter_piping_done_at" | "conversion_done_at"> | null | undefined,
): string {
  switch (workState(scope, rec)) {
    case "done":
      return "Conversion done";
    case "conversion_pending":
      return "Meter fixed · conversion left";
    case "conversion_only_pending":
      return "Conversion only · pending";
    default:
      return "Meter + piping pending";
  }
}

export function workStateBadge(
  scope: WorkScope | null | undefined,
  rec: Pick<MeterRecord, "meter_piping_done_at" | "conversion_done_at"> | null | undefined,
): string {
  switch (workState(scope, rec)) {
    case "done":
      return "bg-emerald-50 text-emerald-700";
    case "conversion_pending":
      return "bg-orange-50 text-orange-700";
    case "conversion_only_pending":
      return "bg-sky-50 text-sky-700";
    default:
      return "bg-amber-50 text-amber-800";
  }
}

/**
 * What still needs attention on this flat. Missing paperwork first; once the
 * paperwork is complete, the remaining sign-offs. This keeps a finished
 * conversion with a missing form from being shown as conversion work again.
 */
export function flatPendingItems(
  scope: WorkScope | null | undefined,
  rec: MeterRecord | null,
): string[] {
  const docs = missingMeterFields(rec, scope ?? "full_lmc");
  if (docs.length > 0) return docs;
  const out: string[] = [];
  if ((scope ?? "full_lmc") === "full_lmc" && !rec?.meter_piping_done_at) {
    out.push("Meter & piping sign-off");
  }
  if (!rec?.conversion_done_at) out.push("Conversion sign-off");
  return out;
}

export function workStateCounts(
  rows: { flat: { work_scope: WorkScope }; record: MeterRecord | null }[],
): Record<WorkState, number> {
  const counts: Record<WorkState, number> = {
    meter_pending: 0,
    conversion_pending: 0,
    conversion_only_pending: 0,
    done: 0,
  };
  for (const row of rows) {
    counts[workState(row.flat.work_scope, row.record)] += 1;
  }
  return counts;
}
