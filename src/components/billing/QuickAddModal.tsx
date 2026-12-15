import { useEffect, useMemo, useState } from "react";
import { Button, Field, Modal, inputClass } from "../ui";
import { createWorkEntryWithClaims } from "../../lib/billingDb";
import {
  docTypeLabel,
  eligibleFlatsForItem,
  inr,
  num,
  plainMoney,
  prettyPeriod,
  shortTitle,
  stageShortLabel,
  type BillingBill,
  type BillingContract,
  type BillingDocumentRule,
  type BillingItem,
  type BillingOpeningRow,
  type BillingSiteAlias,
  type BillingStage,
  type BillingWorkEntry,
  type FlatDetailRow,
  type WorkEntryDetails,
} from "../../lib/billing";
import type { MeterRecord, SiteFlat, WorkLocation } from "../../lib/types";
import { todayISO } from "../../lib/dates";

export function QuickAddModal({
  contract,
  bill,
  items,
  stages,
  rules,
  locations,
  aliases,
  flats,
  records,
  openingRows,
  entries,
  profileId,
  allowedSiteIds,
  initialSiteId,
  onClose,
  onSaved,
}: {
  contract: BillingContract;
  bill: BillingBill;
  items: BillingItem[];
  stages: BillingStage[];
  rules: BillingDocumentRule[];
  locations: WorkLocation[];
  aliases: BillingSiteAlias[];
  flats: SiteFlat[];
  records: MeterRecord[];
  openingRows: BillingOpeningRow[];
  entries: BillingWorkEntry[];
  profileId: string;
  allowedSiteIds?: string[];
  initialSiteId?: string;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const activeLocations = useMemo(
    () =>
      locations.filter(
        (l) => l.active && (!allowedSiteIds || allowedSiteIds.includes(l.id)),
      ),
    [locations, allowedSiteIds],
  );
  const [siteId, setSiteId] = useState(() => {
    if (initialSiteId && activeLocations.some((l) => l.id === initialSiteId)) {
      return initialSiteId;
    }
    return activeLocations[0]?.id ?? "";
  });
  const [itemId, setItemId] = useState("");
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<"flat" | "manual">("manual");
  const [selectedFlats, setSelectedFlats] = useState<Set<string>>(new Set());
  const [manualQty, setManualQty] = useState("");
  const [selectedStages, setSelectedStages] = useState<Set<string>>(new Set());
  const [workDate, setWorkDate] = useState(todayISO());
  const [inspection, setInspection] = useState("");
  const [remarks, setRemarks] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recentKey = `billing-recent-${contract.key}`;
  const [recentCodes, setRecentCodes] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(recentKey);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });
  const rememberItem = (code: string) => {
    setRecentCodes((prev) => {
      const next = [code, ...prev.filter((c) => c !== code)].slice(0, 5);
      try {
        localStorage.setItem(recentKey, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const contractItems = useMemo(
    () => items.filter((i) => i.contract_key === contract.key && i.active),
    [items, contract.key],
  );
  const item = contractItems.find((i) => i.id === itemId) ?? null;
  const site = activeLocations.find((l) => l.id === siteId) ?? null;
  const alias =
    aliases.find((a) => a.contract_key === contract.key && a.location_id === siteId)?.alias ??
    site?.name ??
    "";

  const eligible = useMemo(() => {
    if (!item || !site || !item.flat_source) return [];
    return eligibleFlatsForItem({
      contractKey: contract.key,
      item,
      locationId: site.id,
      locationName: site.name,
      alias,
      flats,
      records,
      openingRows,
      entries,
    });
  }, [item, site, alias, flats, records, openingRows, entries, contract.key]);

  useEffect(() => {
    if (!item) return;
    setSelectedStages(
      new Set(
        stages
          .filter((s) => s.item_id === item.id && s.active !== false && !s.is_retention)
          .map((s) => s.id),
      ),
    );
    setSelectedFlats(new Set());
    setManualQty("");
  }, [itemId, item, stages]);

  useEffect(() => {
    if (!item) return;
    setMode(item.flat_source && eligible.length > 0 ? "flat" : "manual");
  }, [itemId, siteId, item?.flat_source, eligible.length]);

  useEffect(() => {
    setSelectedFlats(new Set());
    setManualQty("");
  }, [siteId]);

  const stageList = useMemo(
    () =>
      item
        ? stages
            .filter((s) => s.item_id === item.id && s.active)
            .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
        : [],
    [item, stages],
  );

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = contractItems.filter(
      (i) => !q || i.code.toLowerCase().includes(q) || shortTitle(i).toLowerCase().includes(q) || i.title.toLowerCase().includes(q),
    );
    if (!q) {
      list.sort((a, b) => {
        const ia = recentCodes.indexOf(a.code);
        const ib = recentCodes.indexOf(b.code);
        return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
      });
    }
    return list.slice(0, 80);
  }, [contractItems, query, recentCodes]);

  const flatQty = useMemo(
    () =>
      eligible
        .filter((e) => selectedFlats.has(e.flat.id))
        .reduce((sum, e) => sum + num(e.qty), 0),
    [eligible, selectedFlats],
  );

  const qty = item?.flat_source && mode === "flat" ? flatQty : Number(manualQty) || 0;
  const itemRules = item ? rules.filter((r) => r.item_id === item.id && r.required) : [];

  const toggleStage = (id: string) => {
    setSelectedStages((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleFlat = (id: string) => {
    setSelectedFlats((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const save = async (close: boolean) => {
    if (saving) return;
    setError(null);
    if (!item) {
      setError("Select the SOR work item.");
      return;
    }
    if (!site) {
      setError("Select the site.");
      return;
    }
    if (!(qty > 0)) {
      setError(
        item.flat_source && mode === "flat"
          ? "Select at least one eligible flat."
          : "Enter a quantity greater than 0.",
      );
      return;
    }
    if (selectedStages.size === 0) {
      setError("Select at least one percentage to claim.");
      return;
    }
    let details: WorkEntryDetails | null = null;
    let source: "manual" | "flat" = "manual";
    if (item.flat_source && mode === "flat") {
      const chosen = eligible.filter((e) => selectedFlats.has(e.flat.id));
      const rows: FlatDetailRow[] = chosen.map((e) => e.detail);
      details = { rows };
      source = "flat";
    }
    const chosenStages = stageList.filter((s) => selectedStages.has(s.id));
    setSaving(true);
    try {
      await createWorkEntryWithClaims({
        contract_key: contract.key,
        bill_id: bill.id,
        location_id: site.id,
        item,
        work_date: workDate || todayISO(),
        qty,
        inspection_report_no: inspection.trim() || null,
        remarks: remarks.trim() || null,
        source,
        details,
        profileId,
        stages: chosenStages,
      });
      await onSaved();
      if (close) onClose();
      else {
        setItemId("");
        setQuery("");
        setSelectedStages(new Set());
        setSelectedFlats(new Set());
        setManualQty("");
        setInspection("");
        setRemarks("");
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the work claim.");
    } finally {
      setSaving(false);
    }
  };

  if (activeLocations.length === 0) {
    return (
      <Modal title={`Add work to ${bill.ra_no}`} onClose={onClose}>
        <div className="space-y-4">
          <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800">
            No sites have been added to {bill.ra_no} yet. Add a site to the bill first, then add
            work here.
          </p>
          <Button onClick={onClose} className="w-full py-2.5">
            Close
          </Button>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title={`Add work to ${bill.ra_no}`} onClose={onClose} wide>
      <div className="space-y-4">
        <p className="rounded-xl bg-slate-50 p-2.5 text-[11px] text-slate-500">
          {contract.name} · {prettyPeriod(bill.period_start, bill.period_end)}. Work added here is
          measured in this period's draft and the selected percentages are claimed in it.
        </p>

        <Field label="Site">
          <select
            value={siteId}
            onChange={(e) => {
              setSiteId(e.target.value);
              setSelectedFlats(new Set());
            }}
            className={inputClass}
          >
            <option value="">Select site…</option>
            {activeLocations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </Field>

        {!item ? (
          <div>
            <Field label="Work item (SOR)" hint="Search by code or work description.">
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className={inputClass}
                placeholder="e.g. conversion, 17, 2.1.2, MLC"
              />
            </Field>
            <div className="mt-2 max-h-64 space-y-1 overflow-y-auto rounded-xl border border-slate-200 p-1.5">
              {filteredItems.map((i) => (
                <button
                  key={i.id}
                  type="button"
                  onClick={() => {
                    setItemId(i.id);
                    rememberItem(i.code);
                    setQuery("");
                  }}
                  className="block w-full rounded-lg px-2.5 py-2 text-left active:bg-brand-50"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-brand-700">{i.code}</span>
                    <span className="text-[10px] text-slate-400">
                      {recentCodes.includes(i.code) ? "Recent · " : ""}
                      {i.uom ?? ""}
                      {i.flat_source ? " · flat-based" : ""}
                    </span>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-xs text-slate-700">{shortTitle(i)}</p>
                </button>
              ))}
              {filteredItems.length === 0 ? (
                <p className="p-3 text-xs text-slate-400">No SOR item matches that search.</p>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-brand-100 bg-brand-50/60 p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-bold text-brand-800">
                  {item.code} · {item.uom ?? ""}
                </p>
                <p className="mt-0.5 text-xs font-semibold text-slate-800">{shortTitle(item)}</p>
                <p className="mt-0.5 line-clamp-2 text-[10px] text-slate-500">{item.title}</p>
              </div>
              <button
                type="button"
                onClick={() => setItemId("")}
                className="shrink-0 rounded-lg px-2 py-1 text-[11px] font-semibold text-brand-700 active:bg-white"
              >
                Change
              </button>
            </div>
          </div>
        )}

        {item ? (
          <>
            {item.flat_source ? (
              <div className="space-y-2">
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={() => setMode("flat")}
                    disabled={eligible.length === 0}
                    className={`flex-1 rounded-xl py-2 text-xs font-semibold ${
                      mode === "flat" ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-600"
                    } disabled:opacity-40`}
                  >
                    Pick from app flats ({eligible.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode("manual")}
                    className={`flex-1 rounded-xl py-2 text-xs font-semibold ${
                      mode === "manual" ? "bg-brand-700 text-white" : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    Enter quantity manually
                  </button>
                </div>
                {mode === "flat" ? (
                  <div className="rounded-xl border border-slate-200 bg-white">
                    <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2">
                      <p className="text-[11px] font-semibold text-slate-600">
                        Eligible flats from app records
                      </p>
                      <div className="flex gap-2 text-[11px] font-semibold text-brand-700">
                        <button
                          type="button"
                          onClick={() => setSelectedFlats(new Set(eligible.map((e) => e.flat.id)))}
                        >
                          Select all
                        </button>
                        <button type="button" onClick={() => setSelectedFlats(new Set())}>
                          Clear
                        </button>
                      </div>
                    </div>
                    <div className="max-h-56 overflow-y-auto p-1.5">
                      {eligible.map((e) => {
                        const checked = selectedFlats.has(e.flat.id);
                        return (
                          <label
                            key={e.flat.id}
                            className={`flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-xs ${
                              checked ? "bg-brand-50" : "active:bg-slate-50"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleFlat(e.flat.id)}
                              className="h-4 w-4"
                            />
                            <span className="min-w-0 flex-1">
                              <span className="font-semibold text-slate-800">
                                {e.flat.flat_number}
                              </span>
                              <span className="ml-1 text-slate-500">
                                {e.flat.consumer_name ?? "—"}
                              </span>
                              <span className="block text-[10px] text-slate-400">
                                BP {e.flat.bp_number ?? "—"} · Meter {e.record.meter_reading ?? "—"} ·{" "}
                                {item.flat_source === "count"
                                  ? "1 no."
                                  : `${num(e.qty).toFixed(2)} m`}
                              </span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label={item.flat_source === "gi_length" || item.flat_source === "mlc_length" ? "Measured length / quantity" : "Quantity"}
                hint={
                  mode === "flat" && item.flat_source
                    ? `${selectedFlats.size} flat(s) selected · computed from app`
                    : `UOM: ${item.uom ?? "—"}`
                }
              >
                <input
                  inputMode="decimal"
                  value={mode === "flat" && item.flat_source ? (flatQty ? String(flatQty) : "") : manualQty}
                  onChange={(e) => setManualQty(e.target.value)}
                  readOnly={mode === "flat" && !!item.flat_source}
                  className={`${inputClass} py-2.5 text-lg font-semibold ${
                    mode === "flat" && item.flat_source ? "bg-slate-50" : ""
                  }`}
                  placeholder="0"
                />
              </Field>
              <Field label="Work date">
                <input
                  type="date"
                  value={workDate}
                  onChange={(e) => setWorkDate(e.target.value || todayISO())}
                  className={`${inputClass} py-2.5`}
                />
              </Field>
            </div>

            <div>
              <p className="mb-1 text-xs font-semibold text-slate-700">
                Which percentage(s) can be claimed now?
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {stageList.map((st) => {
                  const on = selectedStages.has(st.id);
                  const retention = st.is_retention;
                  return (
                    <button
                      key={st.id}
                      type="button"
                      onClick={() => toggleStage(st.id)}
                      className={`rounded-xl border-2 p-2.5 text-left transition ${
                        on
                          ? "border-brand-600 bg-brand-50"
                          : retention
                            ? "border-dashed border-slate-300 bg-slate-50 active:bg-slate-100"
                            : "border-slate-200 bg-white active:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className={`text-sm font-bold ${retention && !on ? "text-slate-600" : "text-slate-900"}`}>
                          {st.percent_label} · {stageShortLabel(st)}
                        </span>
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            on
                              ? "bg-brand-700 text-white"
                              : retention
                                ? "bg-slate-200 text-slate-500"
                                : "bg-slate-100 text-slate-500"
                          }`}
                        >
                          {retention ? (on ? "Claiming retention" : "Held back") : on ? "Claiming" : "Tap to claim"}
                        </span>
                      </div>
                      <p className="mt-1 line-clamp-2 text-[10px] leading-snug text-slate-500">
                        {st.description}
                      </p>
                      {retention ? (
                        <p className="mt-1 text-[9px] font-medium text-amber-700">
                          Retention — usually paid only at contract completion.
                        </p>
                      ) : null}
                      <p className="mt-1 text-[11px] font-semibold text-slate-700">
                        Rate {inr(num(st.payable_rate))}
                        {qty > 0 ? (
                          <span className="ml-2 text-brand-700">
                            = {inr(qty * num(st.payable_rate))}
                          </span>
                        ) : null}
                      </p>
                    </button>
                  );
                })}
              </div>
              <p className="mt-1 text-[10px] text-slate-400">
                All non-retention stages are selected by default — untick any not ready yet. Other
                stages stay under Pending stage claims; the last % is held-back retention.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Inspection report no. (optional)">
                <input
                  value={inspection}
                  onChange={(e) => setInspection(e.target.value)}
                  className={`${inputClass} py-2.5`}
                  placeholder="e.g. AK/BLR/GI/INV/NB/CO/51"
                />
              </Field>
              <Field label="Remarks (optional)">
                <input
                  value={remarks}
                  onChange={(e) => setRemarks(e.target.value)}
                  className={`${inputClass} py-2.5`}
                  placeholder="e.g. utility & kitchen piping"
                />
              </Field>
            </div>

            {itemRules.length > 0 ? (
              <div className="rounded-xl bg-amber-50 p-3">
                <p className="text-[11px] font-bold text-amber-800">
                  Documents needed before this bill can be finalised
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {itemRules.map((r) => (
                    <span
                      key={r.id}
                      className="rounded-full bg-white px-2 py-0.5 text-[10px] font-semibold text-amber-800"
                    >
                      {r.label || docTypeLabel(r.doc_type)}
                      {r.scope === "flat" && mode === "flat" && item.flat_source
                        ? " · per flat"
                        : r.scope === "flat"
                          ? " · per entry"
                          : ""}
                    </span>
                  ))}
                </div>
                <p className="mt-1.5 text-[10px] text-amber-700">
                  You can add the work now; upload the missing files in the bill before finalising.
                </p>
              </div>
            ) : null}

            <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
              <div className="flex items-center justify-between">
                <span>
                  {selectedStages.size} stage{selectedStages.size === 1 ? "" : "s"} selected
                </span>
                <span className="text-base font-bold text-slate-900">
                  {qty > 0
                    ? inr(
                        qty *
                          stageList
                            .filter((s) => selectedStages.has(s.id))
                            .reduce((sum, s) => sum + num(s.payable_rate), 0),
                      )
                    : "—"}
                </span>
              </div>
              <p className="mt-0.5 text-[10px] text-slate-400">
                {qty > 0
                  ? `${plainMoney(qty, 3)} ${item.uom ?? ""} × selected payable rate(s)`
                  : "Enter quantity / pick flats and select percentages."}
              </p>
            </div>
          </>
        ) : null}

        {error ? (
          <p className="rounded-xl bg-red-50 p-2.5 text-sm font-medium text-red-700">{error}</p>
        ) : null}

        <div className="flex gap-2">
          <Button
            variant="secondary"
            onClick={() => void save(false)}
            disabled={saving || !item}
            className="flex-1 py-3"
          >
            {saving ? "Saving…" : "Add & next"}
          </Button>
          <Button
            onClick={() => void save(true)}
            disabled={saving || !item}
            className="flex-[1.3] py-3"
          >
            {saving ? "Saving…" : "Add to draft"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
