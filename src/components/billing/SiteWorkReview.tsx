import { useMemo, useState } from "react";
import { Button, CollapsibleCard } from "../ui";
import {
  addSelectedSiteWork,
  type SiteWorkSuggestion,
} from "../../lib/billingSiteSuggestions";
import {
  num,
  plainMoney,
  prettyDate,
  shortTitle,
  type BillingBill,
  type BillingContract,
  type EligibleFlat,
} from "../../lib/billing";
import type { MeterRecord, SiteFlat } from "../../lib/types";

/**
 * Site work review: clean collapsible cards showing all recorded flat work for the site plus
 * an explicit tap-to-select list for the AOP. Nothing is auto-added; every selection starts empty.
 */
export function SiteWorkReview({
  contract,
  bill,
  siteId,
  siteName,
  suggestions,
  flats,
  records,
  profileId,
  onSaved,
}: {
  contract: BillingContract;
  bill: BillingBill;
  siteId: string;
  siteName: string;
  suggestions: SiteWorkSuggestion[];
  flats: SiteFlat[];
  records: MeterRecord[];
  profileId: string;
  onSaved: () => Promise<void> | void;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const recByFlat = useMemo(() => new Map(records.map((r) => [r.site_flat_id, r])), [records]);

  const recorded = useMemo(() => {
    const list: { flat: SiteFlat; rec: MeterRecord }[] = [];
    for (const flat of flats) {
      if (!flat.active || flat.location_id !== siteId) continue;
      const rec = recByFlat.get(flat.id);
      if (rec) list.push({ flat, rec });
    }
    return list.sort((a, b) =>
      a.flat.flat_number.localeCompare(b.flat.flat_number, undefined, { numeric: true }),
    );
  }, [flats, recByFlat, siteId]);

  const stats = useMemo(() => {
    let signedMeter = 0;
    let signedConversion = 0;
    let gi = 0;
    let mlc = 0;
    for (const { flat, rec } of recorded) {
      if (rec.meter_piping_done_at && flat.work_scope !== "conversion_only") signedMeter += 1;
      if (rec.conversion_done_at) signedConversion += 1;
      gi += num(rec.gi_pipe_length_m);
      mlc += num(rec.mlc_pipe_length_m);
    }
    return { signedMeter, signedConversion, gi, mlc };
  }, [recorded]);

  const keyOf = (itemId: string, flatId: string) => `${itemId}|${flatId}`;

  const toggleFlat = (itemId: string, flatId: string) => {
    setMessage(null);
    setError(null);
    setSelected((prev) => {
      const next = new Set(prev);
      const k = keyOf(itemId, flatId);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };

  const toggleItem = (s: SiteWorkSuggestion) => {
    setMessage(null);
    setError(null);
    setSelected((prev) => {
      const next = new Set(prev);
      const allSelected = s.eligible.every((f) => next.has(keyOf(s.item.id, f.flat.id)));
      for (const f of s.eligible) {
        const k = keyOf(s.item.id, f.flat.id);
        if (allSelected) next.delete(k);
        else next.add(k);
      }
      return next;
    });
  };

  const selectedGroups = useMemo(
    () =>
      suggestions
        .map((suggestion) => ({
          suggestion,
          flats: suggestion.eligible.filter((f) =>
            selected.has(keyOf(suggestion.item.id, f.flat.id)),
          ),
        }))
        .filter((g) => g.flats.length > 0),
    [suggestions, selected],
  );

  const selectedFlatCount = selectedGroups.reduce((s, g) => s + g.flats.length, 0);

  const handleSave = async () => {
    if (saving || selectedGroups.length === 0 || !profileId) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const count = selectedFlatCount;
      const added = await addSelectedSiteWork({
        contractKey: contract.key,
        billId: bill.id,
        locationId: siteId,
        profileId,
        groups: selectedGroups,
      });
      setSelected(new Set());
      setMessage(
        `${added} work item${added === 1 ? "" : "s"} (${count} flat${count === 1 ? "" : "s"}) added to ${bill.ra_no}.`,
      );
      await onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not add the selected work to the bill.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3">
      {message ? (
        <p className="rounded-2xl bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800 ring-1 ring-emerald-100">
          {message}
        </p>
      ) : null}
      {error ? (
        <p className="rounded-2xl bg-red-50 px-4 py-3 text-xs font-medium text-red-700 ring-1 ring-red-100">
          {error}
        </p>
      ) : null}

      <CollapsibleCard
        title="Recorded work at this site"
        subtitle={`${recorded.length} flat record${recorded.length === 1 ? "" : "s"} · ${stats.signedMeter} meter/piping signed · ${stats.signedConversion} conversion${stats.signedConversion === 1 ? "" : "s"}${stats.gi > 0 ? ` · GI ${plainMoney(stats.gi, 1)} m` : ""}${stats.mlc > 0 ? ` · MLC ${plainMoney(stats.mlc, 1)} m` : ""} · tap to view all info`}
        defaultOpen={false}
      >
        {recorded.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 px-4 py-8 text-center">
            <p className="text-sm font-semibold text-slate-500">No flat records yet</p>
            <p className="mt-1 text-xs text-slate-400">
              Work recorded in the app for {siteName} will appear here.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <RecordStat label="Flat records" value={String(recorded.length)} />
              <RecordStat label="Meter / piping" value={`${stats.signedMeter} signed`} tone="emerald" />
              <RecordStat
                label="Conversions"
                value={`${stats.signedConversion} signed`}
                tone="violet"
              />
              <RecordStat
                label="GI / MLC"
                value={`${plainMoney(stats.gi, 1)} / ${plainMoney(stats.mlc, 1)} m`}
                tone="sky"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {recorded.map(({ flat, rec }) => {
                const commercial = (flat.connection_type ?? "domestic") !== "domestic";
                const conversionOnly = flat.work_scope === "conversion_only";
                const gi = num(rec.gi_pipe_length_m);
                const mlc = num(rec.mlc_pipe_length_m);
                return (
                  <article
                    key={flat.id}
                    className="rounded-2xl border border-slate-200 bg-white p-3.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-bold text-slate-900">
                          {flat.flat_number}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-slate-500">
                          {flat.consumer_name || "No consumer name"}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${
                          commercial
                            ? "bg-amber-50 text-amber-700"
                            : conversionOnly
                              ? "bg-violet-50 text-violet-700"
                              : "bg-slate-100 text-slate-600"
                        }`}
                      >
                        {commercial ? "Commercial" : conversionOnly ? "Conversion only" : "Full LMC"}
                      </span>
                    </div>

                    <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5">
                      <FlatField label="BP No" value={flat.bp_number || "—"} />
                      <FlatField label="Meter No" value={rec.meter_reading || "—"} />
                      <FlatField label="Meter make" value={rec.meter_make || "—"} />
                      <FlatField label="Side" value={rec.meter_side || "—"} />
                      <FlatField
                        label="GI pipe"
                        value={gi ? `${plainMoney(gi, 3)} m` : "—"}
                      />
                      <FlatField
                        label="MLC pipe"
                        value={mlc ? `${plainMoney(mlc, 3)} m` : "—"}
                      />
                      <FlatField
                        label="Work date"
                        value={rec.work_date ? prettyDate(rec.work_date) : "—"}
                      />
                      <FlatField label="Application" value={flat.application_no || "—"} />
                    </dl>

                    <div className="mt-3 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3">
                      {rec.meter_piping_done_at && !conversionOnly ? (
                        <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-700">
                          Meter/piping ✓ {prettyDate(rec.meter_piping_done_at.slice(0, 10))}
                        </span>
                      ) : null}
                      {rec.conversion_done_at ? (
                        <span className="rounded-full bg-violet-50 px-2.5 py-1 text-[10px] font-semibold text-violet-700">
                          Conversion ✓ {prettyDate(rec.conversion_done_at.slice(0, 10))}
                        </span>
                      ) : null}
                      {!rec.conversion_done_at &&
                      (!rec.meter_piping_done_at || conversionOnly) ? (
                        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-semibold text-slate-500">
                          Not signed off
                        </span>
                      ) : null}
                      <span className="rounded-full bg-slate-50 px-2.5 py-1 text-[10px] font-medium text-slate-500">
                        {rec.meter_photo_path ? "Meter photo ✓" : "No meter photo"}
                      </span>
                      <span className="rounded-full bg-slate-50 px-2.5 py-1 text-[10px] font-medium text-slate-500">
                        {rec.valve_photo_path ? "Valve photo ✓" : "No valve photo"}
                      </span>
                      {rec.form_photo_path ? (
                        <span className="rounded-full bg-sky-50 px-2.5 py-1 text-[10px] font-semibold text-sky-700">
                          GAIL form linked
                        </span>
                      ) : null}
                    </div>

                    {rec.remarks ? (
                      <p className="mt-2.5 rounded-xl bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
                        Note: {rec.remarks}
                      </p>
                    ) : null}
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </CollapsibleCard>

      <CollapsibleCard
        title={`Add work to ${bill.ra_no} AOP`}
        subtitle={
          suggestions.length === 0
            ? "No pending recorded work to add"
            : `${suggestions.length} work item${suggestions.length === 1 ? "" : "s"} available · nothing is auto-added`
        }
        badge={selectedFlatCount > 0 ? `${selectedFlatCount} selected` : "Select work"}
        defaultOpen={true}
      >
        {suggestions.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 px-4 py-8 text-center">
            <p className="text-sm font-semibold text-slate-500">Nothing left to add from app records</p>
            <p className="mt-1 text-xs text-slate-400">
              {contract.key === "amar_katke_lmc"
                ? recorded.length > 0
                  ? "Already-added items are in the bill above. Use + Add manual work for extra items."
                  : "No completed flat work recorded for this site yet."
                : "Flat-level app records apply to LMC. Use + Add manual work for PE/other entries."}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="space-y-2.5">
              {suggestions.map((s) => {
                const allSelected = s.eligible.every((f) =>
                  selected.has(keyOf(s.item.id, f.flat.id)),
                );
                const someSelected = s.eligible.some((f) =>
                  selected.has(keyOf(s.item.id, f.flat.id)),
                );
                const selectedCount = s.eligible.filter((f) =>
                  selected.has(keyOf(s.item.id, f.flat.id)),
                ).length;
                return (
                  <div
                    key={s.item.id}
                    className={`overflow-hidden rounded-2xl bg-white ring-1 transition ${
                      someSelected ? "ring-brand-400 shadow-sm" : "ring-slate-200"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleItem(s)}
                      className="flex w-full items-center gap-3 p-3.5 text-left active:bg-slate-50"
                    >
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-xs font-bold ${
                          allSelected
                            ? "border-brand-600 bg-brand-600 text-white"
                            : someSelected
                              ? "border-brand-500 bg-brand-50 text-brand-700"
                              : "border-slate-300 bg-white text-transparent"
                        }`}
                      >
                        {allSelected ? "✓" : someSelected ? "–" : "·"}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-slate-900">
                          {s.item.code} · {shortTitle(s.item)}
                        </span>
                        <span className="mt-0.5 block truncate text-xs text-slate-500">
                          {s.eligible.length} flat{s.eligible.length === 1 ? "" : "s"} ·{" "}
                          {s.eligible
                            .slice(0, 3)
                            .map((f) => f.flat.flat_number)
                            .join(", ")}
                          {s.eligible.length > 3 ? ` +${s.eligible.length - 3} more` : ""}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-sm font-bold tabular-nums text-slate-900">
                          {plainMoney(s.qty, s.qty % 1 === 0 ? 0 : 3)} {s.item.uom ?? ""}
                        </span>
                        <span className="mt-0.5 block text-[10px] font-medium text-slate-400">
                          {someSelected ? `${selectedCount} selected` : "Tap to select all"}
                        </span>
                      </span>
                    </button>

                    <details className="group/flats border-t border-slate-100">
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3.5 py-2.5 text-xs font-semibold text-brand-700 active:bg-slate-50 [&::-webkit-details-marker]:hidden">
                        <span>Choose individual flats ({s.eligible.length})</span>
                        <span className="text-sm text-slate-400 transition group-open/flats:rotate-180">
                          ▾
                        </span>
                      </summary>
                      <div className="space-y-2 border-t border-slate-100 bg-slate-50/60 p-3">
                        {s.eligible.map((f: EligibleFlat) => {
                          const checked = selected.has(keyOf(s.item.id, f.flat.id));
                          return (
                            <button
                              type="button"
                              key={f.flat.id}
                              onClick={() => toggleFlat(s.item.id, f.flat.id)}
                              className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition active:bg-slate-50 ${
                                checked
                                  ? "border-brand-300 bg-brand-50/50"
                                  : "border-slate-200 bg-white"
                              }`}
                            >
                              <span
                                className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md border text-xs font-bold ${
                                  checked
                                    ? "border-brand-600 bg-brand-600 text-white"
                                    : "border-slate-300 bg-white text-transparent"
                                }`}
                              >
                                ✓
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-xs font-semibold text-slate-800">
                                  {f.flat.flat_number}
                                  {f.flat.consumer_name ? (
                                    <span className="font-normal text-slate-500">
                                      {" "}
                                      · {f.flat.consumer_name}
                                    </span>
                                  ) : null}
                                </span>
                                <span className="mt-0.5 block truncate text-[11px] text-slate-500">
                                  {[
                                    f.detail.meter_no ? `Meter ${f.detail.meter_no}` : null,
                                    f.detail.meter_make,
                                    f.detail.meter_side,
                                    f.detail.date ? prettyDate(f.detail.date) : "No date",
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                                </span>
                              </span>
                              <span className="shrink-0 text-xs font-bold tabular-nums text-slate-800">
                                {plainMoney(f.qty, f.qty % 1 === 0 ? 0 : 3)} {s.item.uom ?? ""}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </details>
                  </div>
                );
              })}
            </div>

            <div className="rounded-2xl bg-slate-50 p-3.5 ring-1 ring-slate-200/70">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900">
                    {selectedFlatCount === 0
                      ? "Nothing selected yet"
                      : `${selectedGroups.length} work item${selectedGroups.length === 1 ? "" : "s"} · ${selectedFlatCount} flat${selectedFlatCount === 1 ? "" : "s"}`}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    Tap a work item or individual flat above to select it.
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-white px-2.5 py-1 text-[10px] font-semibold text-slate-500 ring-1 ring-slate-200">
                  Nothing auto-added
                </span>
              </div>

              {selectedGroups.length > 0 ? (
                <div className="mt-3 space-y-1.5 rounded-xl bg-white p-3 ring-1 ring-slate-200/70">
                  {selectedGroups.map((g) => {
                    const qty = g.flats.reduce((sum, f) => sum + num(f.qty), 0);
                    return (
                      <div
                        key={g.suggestion.item.id}
                        className="flex items-center justify-between gap-3 text-xs"
                      >
                        <span className="min-w-0 truncate text-slate-600">
                          <b className="font-semibold text-slate-800">
                            {g.suggestion.item.code}
                          </b>{" "}
                          · {g.flats.length} flat{g.flats.length === 1 ? "" : "s"}
                        </span>
                        <span className="shrink-0 font-bold tabular-nums text-slate-800">
                          {plainMoney(qty, qty % 1 === 0 ? 0 : 3)} {g.suggestion.item.uom ?? ""}
                        </span>
                      </div>
                    );
                  })}
                  <p className="border-t border-slate-100 pt-2 text-[10px] text-slate-400">
                    Non-retention stages only; retention is held back.
                  </p>
                </div>
              ) : null}

              <Button
                onClick={() => void handleSave()}
                disabled={saving || selectedFlatCount === 0 || !profileId}
                className="mt-3 w-full py-3 text-sm"
              >
                {saving
                  ? "Adding to AOP…"
                  : selectedFlatCount === 0
                    ? "Select work to add"
                    : `Add selected to ${bill.ra_no} (${selectedFlatCount})`}
              </Button>
            </div>
          </div>
        )}
      </CollapsibleCard>
    </div>
  );
}

function RecordStat({
  label,
  value,
  tone = "slate",
}: {
  label: string;
  value: string;
  tone?: "slate" | "emerald" | "violet" | "sky";
}) {
  const cls =
    tone === "emerald"
      ? "bg-emerald-50 text-emerald-800 ring-emerald-100"
      : tone === "violet"
        ? "bg-violet-50 text-violet-800 ring-violet-100"
        : tone === "sky"
          ? "bg-sky-50 text-sky-800 ring-sky-100"
          : "bg-slate-50 text-slate-800 ring-slate-200/70";
  return (
    <div className={`rounded-2xl px-3 py-2.5 ring-1 ${cls}`}>
      <p className="text-[10px] font-semibold uppercase tracking-wide opacity-60">{label}</p>
      <p className="mt-1 text-sm font-bold leading-tight tabular-nums">{value}</p>
    </div>
  );
}

function FlatField({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] font-medium uppercase tracking-wide text-slate-400">{label}</dt>
      <dd className="mt-0.5 truncate text-xs font-semibold text-slate-700">{value}</dd>
    </div>
  );
}
