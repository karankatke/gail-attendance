import { meterHistory } from "../lib/meterHistory";
import type { MeterEditAction, MeterRecord } from "../lib/types";

const ACTION_LABEL: Record<MeterEditAction, string> = {
  created: "Created",
  locked: "Locked",
  unlocked: "Unlocked",
  edited: "Edited",
};

const ACTION_STYLE: Record<MeterEditAction, string> = {
  created: "text-slate-700",
  locked: "text-amber-700",
  unlocked: "text-teal-700",
  edited: "text-brand-700",
};

function when(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Append-only lock/unlock/edit trail for a meter record. */
export function MeterHistory({
  record,
  profileNames,
  className = "",
}: {
  record: MeterRecord;
  profileNames?: Map<string, string>;
  className?: string;
}) {
  const edits = meterHistory(record).slice().reverse();
  if (edits.length === 0) return null;

  return (
    <div className={`rounded-xl border border-slate-200 bg-white p-3 ${className}`}>
      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
        Edit history
      </p>
      <div className="mt-2 space-y-2">
        {edits.map((edit) => {
          const name = edit.by_name || profileNames?.get(edit.by) || "Supervisor";
          return (
            <div key={edit.id} className="rounded-lg bg-slate-50 p-2">
              <div className="flex items-start justify-between gap-2">
                <p className={`text-xs font-bold ${ACTION_STYLE[edit.action]}`}>
                  {ACTION_LABEL[edit.action]} · {name}
                </p>
                <p className="shrink-0 text-[10px] text-slate-400">{when(edit.at)}</p>
              </div>
              {edit.note ? (
                <p className="mt-0.5 text-[11px] text-slate-500">{edit.note}</p>
              ) : null}
              {edit.changes.length > 0 ? (
                <div className="mt-1 space-y-0.5">
                  {edit.changes.map((change, index) => (
                    <p
                      key={`${edit.id}-${change.field}-${index}`}
                      className="text-[11px] leading-snug text-slate-600"
                    >
                      <span className="font-semibold">{change.label}:</span> {change.from}{" "}
                      <span className="text-slate-400">→</span>{" "}
                      <span className="font-semibold text-slate-800">{change.to}</span>
                    </p>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
