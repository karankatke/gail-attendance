import { useMemo, useState } from "react";
import { Button } from "../ui";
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
 * Shows everything recorded for a site from the app (flats + meter records) and lets the owner
 * choose exactly which work items/flats go into this bill's AOP. Nothing is ever auto-added:
 * every selection starts empty and is only saved when the owner taps "Add selected".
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

  const selectedGroups = useMemo(() => {
    return suggestions
      .map((suggestion) => ({
        suggestion,
        flats: suggestion.eligible.filter((f) => selected.has(keyOf(suggestion.item.id, f.flat.id))),
      }))
      .filter((g) => g.flats.length > 0);
  }, [suggestions, selected]);

  const selectedFlatCount = selectedGroups.reduce((s, g) => s + g.flats.length, 0);

  const handleSave = async () => {
    if (saving || selectedGroups.length === 0 || !profileId) return;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const added = await addSelectedSiteWork({
        contractKey: contract.key,
        billId: bill.id,
        locationId: siteId,
        profileId,
        groups: selectedGroups,
      });
      setSelected(new Set());
      setMessage(
        `${added} work item${added === 1 ? "" : "s"} (${selectedFlatCount} flat${selectedFlatCount === 1 ? "" : "s"}) added to ${bill.ra_no}.`,
      );
      await onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not add the selected work to the bill.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-2 space-y-2.5 border-t border-slate-100 pt-2">
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
          Work recorded at this site
        </p>
        <div className="flex flex-wrap gap-1">
          <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[9px] font-semibold text-slate-600">
            {recorded.length} flat rec{recorded.length === 1 ? "" : "s"}
          </span>
          <span className="rounded-full bg-emerald-50 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-700">
            {stats.signedMeter} meter/piping signed
          </span>
          <span className="rounded-full bg-violet-50 px-1.5 py-0.5 text-[9px] font-semibold text-violet-700">
            {stats.signedConversion} conversion{stats.signedConversion === 1 ? "" : "s"}
          </span>
          {stats.gi > 0 ? (
            <span className="rounded-full bg-sky-50 px-1.5 py-0.5 text-[9px] font-semibold text-sky-700">
              GI {plainMoney(stats.gi, 3)} m
            </span>
          ) : null}
          {stats.mlc > 0 ? (
            <span className="rounded-full bg-sky-50 px-1.5 py-0.5 text-[9px] font-semibold text-sky-700">
              MLC {plainMoney(stats.mlc, 3)} m
            </span>
          ) : null}
        </div>
      </div>

      {recorded.length === 0 ? (
        <p className="rounded-xl border border-dashed border-slate-200 p-3 text-center text-[11px] text-slate-400">
          No flat records recorded for {siteName} yet.
        </p>
      ) : (
        <div className="max-h-72 overflow-auto rounded-xl border border-slate-200">
          <table className="w-full min-w-[780px] text-left text-[10px]">
            <thead className="sticky top-0 bg-slate-50 text-slate-500">
              <tr>
                <th className="px-2 py-1.5 font-medium">Flat / Consumer</th>
                <th className="px-1.5 py-1.5 font-medium">Tower / BP</th>
                <th className="px-1.5 py-1.5 font-medium">Meter</th>
                <th className="px-1.5 py-1.5 font-medium">Make / Side</th>
                <th className="px-1.5 py-1.5 text-right font-medium">GI (m)</th>
                <th className="px-1.5 py-1.5 text-right font-medium">MLC (m)</th>
                <th className="px-1.5 py-1.5 font-medium">Work date</th>
                <th className="px-2 py-1.5 font-medium">Sign-off</th>
              </tr>
            </thead>
            <tbody>
              {recorded.map(({ flat, rec }) => {
                const commercial = (flat.connection_type ?? "domestic") !== "domestic";
                const conversionOnly = flat.work_scope === "conversion_only";
                const gi = num(rec.gi_pipe_length_m);
                const mlc = num(rec.mlc_pipe_length_m);
                return (
                  <tr key={flat.id} className="border-t border-slate-100 align-top">
                    <td className="px-2 py-1.5">
                      <p className="font-bold text-slate-800">{flat.flat_number}</p>
                      {flat.consumer_name ? (
                        <p className="text-slate-500">{flat.consumer_name}</p>
                      ) : null}
                      {flat.application_no ? (
                        <p className="text-slate-400">App {flat.application_no}</p>
                      ) : null}
                      {rec.remarks ? (
                        <p
                          className="max-w-[140px] truncate text-slate-400"
                          title={rec.remarks}
                        >
                          Note: {rec.remarks}
                        </p>
                      ) : null}
                      <div className="mt-0.5 flex flex-wrap gap-1">
                        {commercial ? (
                          <span className="rounded bg-amber-50 px-1 py-0.5 text-[8px] font-semibold text-amber-700">
                            Commercial
                          </span>
                        ) : null}
                        {conversionOnly ? (
                          <span className="rounded bg-violet-50 px-1 py-0.5 text-[8px] font-semibold text-violet-700">
                            Conversion only
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className="px-1.5 py-1.5 text-slate-500">
                      <p>{flat.tower || flat.floor != null ? [flat.tower, flat.floor != null ? `Floor ${flat.floor}` : null].filter(Boolean).join(" · ") : "—"}</p>
                      <p className="tabular-nums">{flat.bp_number || "—"}</p>
                    </td>
                    <td className="px-1.5 py-1.5 tabular-nums text-slate-600">
                      {rec.meter_reading || "—"}
                    </td>
                    <td className="px-1.5 py-1.5 text-slate-500">
                      <p>{rec.meter_make || "—"}</p>
                      <p>{rec.meter_side || "—"}</p>
                    </td>
                    <td className="px-1.5 py-1.5 text-right tabular-nums text-slate-600">
                      {gi ? plainMoney(gi, 3) : "—"}
                    </td>
                    <td className="px-1.5 py-1.5 text-right tabular-nums text-slate-600">
                      {mlc ? plainMoney(mlc, 3) : "—"}
                    </td>
                    <td className="px-1.5 py-1.5 text-slate-500">
                      {rec.work_date ? prettyDate(rec.work_date) : "—"}
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="flex flex-col gap-0.5">
                        {rec.meter_piping_done_at && !conversionOnly ? (
                          <span className="w-fit rounded bg-emerald-50 px-1 py-0.5 text-[8px] font-semibold text-emerald-700">
                            Meter/piping ✓{" "}
                            {prettyDate(rec.meter_piping_done_at.slice(0, 10))}
                          </span>
                        ) : null}
                        {rec.conversion_done_at ? (
                          <span className="w-fit rounded bg-violet-50 px-1 py-0.5 text-[8px] font-semibold text-violet-700">
                            Conversion ✓ {prettyDate(rec.conversion_done_at.slice(0, 10))}
                          </span>
                        ) : null}
                        {!rec.conversion_done_at &&
                        (!rec.meter_piping_done_at || conversionOnly) ? (
                          <span className="text-[9px] text-slate-400">Not signed off</span>
                        ) : null}
                        {rec.form_photo_path ? (
                          <span className="text-[8px] text-slate-400">GAIL form linked</span>
                        ) : null}
                        <span className="text-[8px] text-slate-400">
                          {rec.meter_photo_path ? "Meter photo ✓" : "No meter photo"}
                          {" · "}
                          {rec.valve_photo_path ? "Valve photo ✓" : "No valve photo"}
                        </span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <div className="space-y-1.5 rounded-xl bg-slate-50 p-2">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            Tap work to add to {bill.ra_no} AOP
          </p>
          <span className="rounded-full bg-white px-2 py-0.5 text-[9px] font-semibold text-slate-500 ring-1 ring-slate-200">
            Nothing auto-added
          </span>
        </div>

        {suggestions.length === 0 ? (
          <p className="rounded-lg border border-dashed border-slate-200 bg-white p-2.5 text-[11px] text-slate-500">
            {contract.key === "amar_katke_lmc"
              ? recorded.length > 0
                ? "No pending app-record work left for this site. Already-added items are shown in the bill; use + Add work for manual items."
                : "No completed flat work recorded for this site yet."
              : "Flat-level app records are used for LMC. Use + Add work to enter manual PE/other work."}
          </p>
        ) : (
          <>
            {suggestions.map((s) => {
              const allSelected = s.eligible.every((f) =>
                selected.has(keyOf(s.item.id, f.flat.id)),
              );
              const someSelected = s.eligible.some((f) =>
                selected.has(keyOf(s.item.id, f.flat.id)),
              );
              return (
                <div
                  key={s.item.id}
                  className={`overflow-hidden rounded-xl bg-white ring-1 ${
                    someSelected ? "ring-sky-300" : "ring-slate-200"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => toggleItem(s)}
                    className="flex w-full items-center gap-2 p-2.5 text-left active:bg-slate-50"
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border text-[10px] font-bold ${
                        allSelected
                          ? "border-sky-600 bg-sky-600 text-white"
                          : someSelected
                            ? "border-sky-500 bg-white text-sky-600"
                            : "border-slate-300 bg-white text-transparent"
                      }`}
                    >
                      {allSelected ? "✓" : someSelected ? "–" : "·"}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[11px] font-bold text-slate-800">
                        {s.item.code} · {shortTitle(s.item)}
                      </span>
                      <span className="block truncate text-[10px] text-slate-500">
                        {s.eligible.length} flat{s.eligible.length === 1 ? "" : "s"} ·{" "}
                        {s.eligible
                          .slice(0, 3)
                          .map((f) => f.flat.flat_number)
                          .join(", ")}
                        {s.eligible.length > 3 ? ` +${s.eligible.length - 3} more` : ""} ·{" "}
                        {s.stages.length} stage{s.stages.length === 1 ? "" : "s"}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-[11px] font-bold text-slate-800">
                        {plainMoney(s.qty, s.qty % 1 === 0 ? 0 : 3)} {s.item.uom ?? ""}
                      </span>
                      <span className="text-[9px] text-slate-400">tap row to select all</span>
                    </span>
                  </button>
                  <details className="border-t border-slate-100">
                    <summary className="cursor-pointer list-none px-2.5 py-1.5 text-[10px] font-semibold text-sky-700 [&::-webkit-details-marker]:hidden">
                      View / choose individual flats ({s.eligible.length}) ▾
                    </summary>
                    <div className="divide-y divide-slate-100 border-t border-slate-100">
                      {s.eligible.map((f: EligibleFlat) => {
                        const checked = selected.has(keyOf(s.item.id, f.flat.id));
                        return (
                          <button
                            type="button"
                            key={f.flat.id}
                            onClick={() => toggleFlat(s.item.id, f.flat.id)}
                            className={`flex w-full items-center gap-2 px-2.5 py-1.5 text-left active:bg-slate-50 ${
                              checked ? "bg-sky-50" : "bg-white"
                            }`}
                          >
                            <span
                              className={`flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border text-[9px] font-bold ${
                                checked
                                  ? "border-sky-600 bg-sky-600 text-white"
                                  : "border-slate-300 bg-white text-transparent"
                              }`}
                            >
                              ✓
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-[10px] font-semibold text-slate-800">
                                {f.flat.flat_number}
                                {f.flat.consumer_name ? (
                                  <span className="font-normal text-slate-500">
                                    {" "}
                                    · {f.flat.consumer_name}
                                  </span>
                                ) : null}
                              </span>
                              <span className="block truncate text-[9px] text-slate-500">
                                {f.detail.meter_no ? `Meter ${f.detail.meter_no} · ` : ""}
                                {f.detail.meter_make ? `${f.detail.meter_make} · ` : ""}
                                {f.detail.meter_side ? `${f.detail.meter_side} · ` : ""}
                                {f.detail.date ? prettyDate(f.detail.date) : "No date"}
                              </span>
                            </span>
                            <span className="shrink-0 text-[10px] font-bold tabular-nums text-slate-700">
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

            {message ? (
              <p className="rounded-lg bg-emerald-50 p-2 text-[11px] font-medium text-emerald-800">
                {message}
              </p>
            ) : null}
            {error ? (
              <p className="rounded-lg bg-red-50 p-2 text-[11px] font-medium text-red-700">
                {error}
              </p>
            ) : null}

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <p className="text-[10px] text-slate-500">
                {selectedFlatCount === 0 ? (
                  "Tap a work row or flat to select"
                ) : (
                  <>
                    <b className="text-slate-700">
                      {selectedGroups.length} item{selectedGroups.length === 1 ? "" : "s"}
                    </b>{" "}
                    · {selectedFlatCount} flat{selectedFlatCount === 1 ? "" : "s"} selected
                  </>
                )}
              </p>
              <Button
                onClick={() => void handleSave()}
                disabled={saving || selectedFlatCount === 0 || !profileId}
                className="shrink-0 px-3 py-1.5 text-[11px]"
              >
                {saving
                  ? "Adding…"
                  : `Add selected to ${bill.ra_no}${selectedFlatCount ? ` (${selectedFlatCount})` : ""}`}
              </Button>
            </div>
            {selectedGroups.some((g) => g.flats.length > 0) ? (
              <p className="text-[9px] text-slate-400">
                Only the selected flats' non-retention stages are added; retention is held back.
                Quantities total{" "}
                {selectedGroups
                  .map(
                    (g) =>
                      `${g.suggestion.item.code} ${plainMoney(
                        g.flats.reduce((s, f) => s + num(f.qty), 0),
                        3,
                      )} ${g.suggestion.item.uom ?? ""}`,
                  )
                  .join(" · ")}
                . Amount shown once added.
              </p>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}
