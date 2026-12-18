import { useMemo, useState, type ReactNode } from "react";
import { Button, Card, CollapsibleCard } from "../ui";
import {
  docTypeLabel,
  inr,
  num,
  plainMoney,
  prettyDate,
  prettyPeriod,
  shortTitle,
  stageShortLabel,
  statusLabel,
  statusTone,
  type BillingBill,
  type BillingClaimLine,
  type BillingContract,
  type BillingItem,
  type BillingLocation,
  type BillingOpeningRow,
  type BillingSiteAlias,
  type BillingWorkEntry,
  type BillModel,
  type RequiredDoc,
} from "../../lib/billing";
import { computeSiteBreakdown } from "../../lib/billingSiteView";
import { BILLING_DOCS_BUCKET, signedDocUrl } from "../../lib/billingDb";
import type { MeterRecord, SiteFlat } from "../../lib/types";

const BASE = import.meta.env.BASE_URL;

export function BillView({
  contract,
  bill,
  model,
  requiredDocs,
  claimLines,
  entries,
  locations,
  openingRows,
  flats,
  records,
  items,
  siteAliases,
  sitesPanel,
  onBack,
  onUpload,
  onRemoveClaim,
  onFinalise,
  onMarkSent,
  onClosePeriod,
  onDownloadExcel,
  onDownloadPdf,
  onDownloadZip,
  onDownloadSahaj,
  onAddWork,
  busy,
  error,
}: {
  contract: BillingContract;
  bill: BillingBill;
  model: BillModel;
  requiredDocs: RequiredDoc[];
  claimLines: BillingClaimLine[];
  entries: BillingWorkEntry[];
  locations: BillingLocation[];
  openingRows: BillingOpeningRow[];
  flats: SiteFlat[];
  records: MeterRecord[];
  items: BillingItem[];
  siteAliases: BillingSiteAlias[];
  sitesPanel?: ReactNode;
  onBack: () => void;
  onUpload: (doc: RequiredDoc) => void;
  onRemoveClaim: (line: BillingClaimLine) => void;
  onFinalise: () => void;
  onMarkSent: () => void;
  onClosePeriod?: () => void;
  onDownloadExcel: () => void;
  onDownloadPdf: () => void;
  onDownloadZip: () => void;
  onDownloadSahaj: () => void;
  onAddWork?: () => void;
  busy: string | null;
  error: string | null;
}) {
  const [showAllItems, setShowAllItems] = useState(false);
  const [viewError, setViewError] = useState<string | null>(null);
  const baseline = model.baseline;
  const totals = model.totals;
  const missing = requiredDocs.filter((d) => !d.satisfied);
  const attached = requiredDocs.filter((d) => d.satisfied);
  const billClaims = useMemo(() => claimLines.filter((c) => c.bill_id === bill.id), [claimLines, bill.id]);
  const entryById = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries]);
  const locName = useMemo(() => new Map(locations.map((l) => [l.id, l.name])), [locations]);
  const siteGroups = useMemo(
    () =>
      computeSiteBreakdown({
        bill,
        contractKey: contract.key,
        model,
        claimLines,
        entries,
        items,
        locations,
        siteAliases,
        flats,
        records,
        openingRows,
      }),
    [bill, contract.key, model, claimLines, entries, items, locations, siteAliases, flats, records, openingRows],
  );
  const editable = bill.status === "open" || bill.status === "ready";
  const canFinalise = bill.status === "ready";

  const relevantItems = useMemo(() => {
    const present = model.items.filter((m) => m.hasActivity);
    if (baseline) return present;
    const claimed = present.filter((m) => Math.abs(m.M) > 0.000001);
    return showAllItems ? present : claimed;
  }, [model.items, baseline, showAllItems]);

  const viewDoc = async (d: RequiredDoc) => {
    setViewError(null);
    if (!d.file_path) return;
    const bucket = d.source === "app_form" ? "meter-photos" : BILLING_DOCS_BUCKET;
    const url = await signedDocUrl(d.file_path, bucket);
    if (!url) {
      setViewError("Could not open this file.");
      return;
    }
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const originalHref = `${BASE}billing/RA-01_${contract.work_type}_printed.xlsx`;

  return (
    <div className="space-y-4">
      <button
        onClick={onBack}
        className="inline-flex items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-semibold text-brand-700 shadow-sm ring-1 ring-slate-200 active:bg-brand-50"
      >
        ← Billing
      </button>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xl font-bold text-slate-900">
            {bill.ra_no} · {contract.name}
          </p>
          <p className="mt-0.5 text-xs text-slate-500">
            {prettyPeriod(bill.period_start, bill.period_end)}
            {bill.submission_date ? ` · submitted ${prettyDate(bill.submission_date)}` : ""}
          </p>
        </div>
        <span className={`rounded-full px-3 py-1 text-[11px] font-bold ${statusTone(bill.status)}`}>
          {statusLabel(bill.status)}
        </span>
      </div>

      {baseline ? (
        <Card className="space-y-3 border-l-4 border-sky-400 p-4">
          <p className="text-sm font-bold text-sky-800">
            RA-01 archive · printed bill sent to GAIL
          </p>
          <p className="text-xs leading-relaxed text-slate-500">
            This view is reconstructed from the RA-01 baseline. The original printed workbook is
            kept untouched.
          </p>
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <a
              href={originalHref}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center justify-center rounded-xl bg-brand-700 px-4 py-2.5 text-xs font-semibold text-white active:bg-brand-800"
            >
              Download original RA-01 printed Excel
            </a>
            <Button
              variant="secondary"
              onClick={onDownloadSahaj}
              disabled={!!busy}
              className="w-full py-2.5 text-xs"
            >
              {busy === "sahaj" ? "Building Sahaj ZIP…" : "Sahaj Upload ZIP (photos + JMR)"}
            </Button>
          </div>
          <p className="text-[11px] leading-relaxed text-slate-400">
            Sahaj ZIP has Meter_Photos/ and Scan_Forms/ folders named by BP number, flat and
            consumer for this bill.
          </p>
        </Card>
      ) : (
        <Card className="space-y-4 p-4">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            <Button onClick={onDownloadExcel} disabled={!!busy} className="w-full py-2.5 text-xs">
              {busy === "excel" ? "Building Excel…" : "Download Excel"}
            </Button>
            <Button variant="secondary" onClick={onDownloadPdf} disabled={!!busy} className="w-full py-2.5 text-xs">
              {busy === "pdf" ? "Building PDF…" : "Annexure PDF"}
            </Button>
            <Button variant="secondary" onClick={onDownloadZip} disabled={!!busy} className="w-full py-2.5 text-xs">
              {busy === "zip" ? "Building ZIP…" : "Documents ZIP"}
            </Button>
          </div>
          <div className="space-y-1.5">
            <Button
              variant="secondary"
              onClick={onDownloadSahaj}
              disabled={!!busy}
              className="w-full py-2.5 text-xs"
            >
              {busy === "sahaj" ? "Building Sahaj ZIP…" : "Sahaj Upload ZIP (Meter photos + JMR scans)"}
            </Button>
            <p className="text-center text-[11px] text-slate-400">
              Folders: Meter_Photos/ and Scan_Forms/ · file names use BP number + flat + consumer ·
              each file kept under 1.5 MB · INDEX.csv lists missing files.
            </p>
          </div>
          {bill.status === "open" ? (
            <div className="space-y-3">
              <p className="rounded-2xl bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-500 ring-1 ring-slate-100">
                This bill is open for its measurement period ({prettyPeriod(bill.period_start, bill.period_end)}).
                It stays open past the period end until you finish and submit it, so you can add
                sites, work and claims whenever you are ready.
              </p>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {onAddWork ? (
                  <Button variant="secondary" onClick={onAddWork} disabled={!!busy} className="w-full py-2.5 text-xs">
                    + Add work to {bill.ra_no}
                  </Button>
                ) : null}
                {onClosePeriod ? (
                  <Button variant="secondary" onClick={onClosePeriod} disabled={!!busy} className="w-full py-2.5 text-xs">
                    Finish bill &amp; review
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}
          {canFinalise ? (
            <div className="space-y-3">
              <Button
                onClick={onFinalise}
                disabled={!!busy || missing.length > 0}
                className="w-full py-3"
              >
                {missing.length > 0
                  ? `Finalise blocked · ${missing.length} document${missing.length === 1 ? "" : "s"} missing`
                  : `Finalise ${bill.ra_no}`}
              </Button>
              <p className="text-xs leading-relaxed text-slate-500">
                You can still add sites, work and claims until you finalise. Upload any missing
                documents, check the bill, then finalise to submit.
              </p>
              {onAddWork ? (
                <Button variant="secondary" onClick={onAddWork} disabled={!!busy} className="w-full py-2.5 text-xs">
                  + Add work to {bill.ra_no}
                </Button>
              ) : null}
            </div>
          ) : null}
          {bill.status === "finalised" ? (
            <Button variant="secondary" onClick={onMarkSent} disabled={!!busy} className="w-full py-2.5 text-xs">
              Mark as sent to GAIL
            </Button>
          ) : null}
          {bill.status === "sent" ? (
            <p className="rounded-2xl bg-sky-50 px-4 py-3 text-xs font-medium text-sky-800 ring-1 ring-sky-100">
              Marked sent to GAIL. This bill is locked.
            </p>
          ) : null}
          {error ? <p className="text-xs font-medium text-red-600">{error}</p> : null}
        </Card>
      )}

      {sitesPanel ? <Card className="space-y-4 p-4">{sitesPanel}</Card> : null}

      <CollapsibleCard title="Bill summary" subtitle="Taxes, recoveries and net payable" defaultOpen>
        <div className="space-y-2.5">
          <SummaryRow label="Contract Value (measured at 100%)" value={inr(totals.contractValue)} />
          <SummaryRow label="Up to previous bill" value={inr(totals.prevTaxable)} />
          <SummaryRow label="This bill value (taxable)" value={inr(totals.taxable)} strong />
          <SummaryRow label={`IGST @ ${num(contract.igst_rate)}%`} value={inr(totals.gst)} />
          <SummaryRow label="Total incl. GST" value={inr(totals.gross)} />
          <SummaryRow label="Income tax + Labour cess + GST TDS" value={inr(totals.recoveries)} />
          <div className="border-t border-slate-200 pt-2.5">
            <SummaryRow label="Net payable this bill" value={inr(totals.net)} strong />
          </div>
          <SummaryRow label="Cumulative work (taxable)" value={inr(totals.cumulativeTaxable)} />
          <SummaryRow label="Retention held back to date (last %)" value={inr(totals.retentionHeld)} />
          <p className="text-[11px] leading-relaxed text-slate-400">
            Retention is the last percentage of each SOR; normally held back and paid when the
            contract is complete.
          </p>
          <p className="rounded-2xl bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600">
            <b>In words:</b> {totals.amountInWords}
          </p>
        </div>
      </CollapsibleCard>

      <Card className="space-y-3 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-brand-700">
            Abstract · what is being claimed
          </p>
          {!baseline && model.items.some((m) => m.hasActivity) ? (
            <button
              onClick={() => setShowAllItems((v) => !v)}
              className="rounded-full bg-slate-100 px-3 py-1 text-[11px] font-semibold text-brand-700 active:bg-slate-200"
            >
              {showAllItems ? "Show this bill items only" : "Show all measured items"}
            </button>
          ) : null}
        </div>
        {relevantItems.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 px-4 py-8 text-center">
            <p className="text-sm font-semibold text-slate-500">Nothing claimed yet</p>
            <p className="mt-1 text-xs text-slate-400">
              Add work from the draft or claim pending stages.
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {relevantItems.map((m) => {
              const claimedQty = Math.max(0, ...m.rows.map((r) => r.J));
              const displayQty = claimedQty > 0 ? claimedQty : m.C;
              return (
                <details
                  key={m.item.id}
                  className="group overflow-hidden rounded-2xl border border-slate-200"
                >
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 bg-slate-50 px-3.5 py-3 active:bg-slate-100 [&::-webkit-details-marker]:hidden">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900">
                        {m.item.code} · {shortTitle(m.item)}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        Qty {plainMoney(displayQty, 3)} {m.item.uom ?? ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <div className="text-right">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                          This bill
                        </p>
                        <p className="text-sm font-bold tabular-nums text-slate-900">{inr(m.M)}</p>
                      </div>
                      <span className="text-xs text-slate-400 transition group-open:rotate-180">▾</span>
                    </div>
                  </summary>
                  <div className="overflow-x-auto border-t border-slate-100">
                    <table className="w-full min-w-[640px] text-left text-[11px]">
                      <thead className="bg-white text-slate-400">
                        <tr>
                          <th className="px-3 py-2 font-medium">Stage</th>
                          <th className="px-2 py-2 text-right font-medium">Qty</th>
                          <th className="px-2 py-2 text-right font-medium">Prev</th>
                          <th className="px-2 py-2 text-right font-medium">This bill</th>
                          <th className="px-2 py-2 text-right font-medium">Cum.</th>
                          <th className="px-2 py-2 text-right font-medium">Rate</th>
                          <th className="px-3 py-2 text-right font-medium">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {m.rows.map((r) => (
                          <tr key={r.stage.id} className="border-t border-slate-100">
                            <td className="px-3 py-2.5">
                              <span className="font-semibold text-slate-700">
                                {r.stage.percent_label} · {stageShortLabel(r.stage)}
                              </span>
                              {r.stage.is_retention ? (
                                <span className="ml-1.5 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                                  Held back
                                </span>
                              ) : null}
                              <span className="block text-[10px] text-slate-400">{r.stage.code}</span>
                            </td>
                            <td className="px-2 py-2.5 text-right tabular-nums text-slate-600">
                              {plainMoney(r.C, 3)}
                            </td>
                            <td className="px-2 py-2.5 text-right tabular-nums text-slate-500">
                              {plainMoney(r.I, 3)}
                            </td>
                            <td
                              className={`px-2 py-2.5 text-right font-semibold tabular-nums ${
                                r.J ? "text-brand-700" : "text-slate-400"
                              }`}
                            >
                              {plainMoney(r.J, 3)}
                            </td>
                            <td className="px-2 py-2.5 text-right tabular-nums text-slate-600">
                              {plainMoney(r.K, 3)}
                            </td>
                            <td className="px-2 py-2.5 text-right tabular-nums text-slate-500">
                              {plainMoney(num(r.stage.payable_rate), 2)}
                            </td>
                            <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-slate-800">
                              {r.M ? plainMoney(r.M, 2) : "—"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </details>
              );
            })}
          </div>
        )}
      </Card>

      <Card className="space-y-3 p-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-brand-700">
            Site-wise claims
          </p>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-500">
            {siteGroups.length} site{siteGroups.length === 1 ? "" : "s"}
          </span>
        </div>
        {siteGroups.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 px-4 py-8 text-center">
            <p className="text-sm font-semibold text-slate-500">No site-wise claims yet</p>
            <p className="mt-1 text-xs text-slate-400">Claims added to this bill will appear here.</p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {siteGroups.map((g) => {
              const gi = g.items
                .filter((i) => i.code.startsWith("13.2"))
                .reduce((s, i) => s + i.qty, 0);
              const mlc = g.items
                .filter((i) => i.code === "16")
                .reduce((s, i) => s + i.qty, 0);
              const meters = g.items
                .filter((i) => i.code === "17")
                .reduce((s, i) => s + i.qty, 0);
              const conversions = g.items
                .filter((i) => i.code === "26")
                .reduce((s, i) => s + i.qty, 0);
              const knownCodes = (code: string) =>
                code.startsWith("13.2") || code === "16" || code === "17" || code === "26";
              const otherCount = g.items.filter((i) => !knownCodes(i.code)).length;
              const parts: string[] = [];
              if (gi > 0) parts.push(`GI ${plainMoney(gi, 3)} m`);
              if (mlc > 0) parts.push(`MLC ${plainMoney(mlc, 3)} m`);
              if (meters > 0) parts.push(`${plainMoney(meters, 0)} meter${meters === 1 ? "" : "s"}`);
              if (conversions > 0)
                parts.push(
                  `${plainMoney(conversions, 0)} conversion${conversions === 1 ? "" : "s"}`,
                );
              const qtySummary =
                parts.length > 0
                  ? parts.join(" · ") + (otherCount > 0 ? ` · +${otherCount} other item${otherCount === 1 ? "" : "s"}` : "")
                  : g.items
                      .slice(0, 4)
                      .map(
                        (i) =>
                          `${i.code} ${plainMoney(i.qty, i.qty % 1 === 0 ? 0 : 3)} ${i.uom}`.trim(),
                      )
                      .join(" · ") +
                    (g.items.length > 4 ? ` · +${g.items.length - 4} more` : "");
              return (
                <details key={g.key} className="group overflow-hidden rounded-2xl border border-slate-200">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-3 bg-slate-50 px-3.5 py-3 active:bg-slate-100 [&::-webkit-details-marker]:hidden">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-slate-900">
                        {g.siteName}
                        {g.flatCount > 0 ? (
                          <span className="ml-1 text-xs font-medium text-slate-500">
                            · {g.flatCount} flat{g.flatCount === 1 ? "" : "s"}
                          </span>
                        ) : null}
                      </p>
                      <p className="mt-0.5 truncate text-xs text-slate-500">{qtySummary}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <div className="text-right">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                          This bill
                        </p>
                        <p className="text-sm font-bold tabular-nums text-slate-900">{inr(g.amount)}</p>
                      </div>
                      <span className="text-xs text-slate-400 transition group-open:rotate-180">▾</span>
                    </div>
                  </summary>
                  <div className="space-y-4 border-t border-slate-100 p-4">
                    <div className="space-y-2">
                      {g.items.map((i) => (
                        <div
                          key={i.itemId}
                          className="flex items-center justify-between gap-3 text-xs"
                        >
                          <span className="min-w-0 truncate text-slate-700">
                            <b>{i.code}</b> · {i.name}
                          </span>
                          <span className="shrink-0 font-semibold tabular-nums text-slate-800">
                            {plainMoney(i.qty, i.qty % 1 === 0 ? 0 : 3)} {i.uom} · {inr(i.amount)}
                          </span>
                        </div>
                      ))}
                    </div>

                    {g.flats.length > 0 ? (
                      <div className="overflow-x-auto rounded-xl border border-slate-200">
                        <table className="w-full min-w-[780px] text-left text-[11px]">
                          <thead className="bg-slate-50 text-slate-500">
                            <tr>
                              <th className="px-3 py-2 font-medium">Flat</th>
                              <th className="px-2 py-2 font-medium">BP</th>
                              <th className="px-2 py-2 font-medium">Meter</th>
                              <th className="px-2 py-2 font-medium">Make</th>
                              <th className="px-2 py-2 font-medium">Side</th>
                              <th className="px-2 py-2 text-right font-medium">GI (m)</th>
                              <th className="px-2 py-2 text-right font-medium">MLC (m)</th>
                              <th className="px-3 py-2 font-medium">Claimed items</th>
                            </tr>
                          </thead>
                          <tbody>
                            {g.flats.map((f) => (
                              <tr key={f.key} className="border-t border-slate-100">
                                <td className="px-3 py-2.5 font-semibold text-slate-800">{f.flatLabel}</td>
                                <td className="px-2 py-2.5 text-slate-500">{f.bpNo || "—"}</td>
                                <td className="px-2 py-2.5 text-slate-500">{f.meterNo || "—"}</td>
                                <td className="px-2 py-2.5 text-slate-500">{f.make || "—"}</td>
                                <td className="px-2 py-2.5 text-slate-500">{f.side || "—"}</td>
                                <td className="px-2 py-2.5 text-right tabular-nums text-slate-600">
                                  {f.giM ? plainMoney(f.giM, 3) : "—"}
                                </td>
                                <td className="px-2 py-2.5 text-right tabular-nums text-slate-600">
                                  {f.mlcM ? plainMoney(f.mlcM, 3) : "—"}
                                </td>
                                <td className="px-3 py-2.5 text-slate-600">{f.claimedItems.join(", ")}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : null}

                    {g.entries.length > 0 ? (
                      <div className="space-y-2">
                        {g.entries.map((e) => (
                          <div
                            key={e.key}
                            className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600"
                          >
                            <div className="flex items-center justify-between gap-3">
                              <span className="min-w-0 truncate font-semibold text-slate-800">
                                {e.itemCode} · {e.itemName}
                              </span>
                              <span className="shrink-0 font-semibold text-slate-800">
                                {inr(e.amount)}
                              </span>
                            </div>
                            <p className="mt-1 leading-relaxed">
                              {prettyDate(e.date)} · Qty {plainMoney(e.qty, 3)} {e.uom}
                              {e.inspection ? ` · Inspection ${e.inspection}` : ""}
                              {e.remarks ? ` · ${e.remarks}` : ""}
                            </p>
                          </div>
                        ))}
                      </div>
                    ) : null}

                    {g.flats.length === 0 && g.entries.length === 0 ? (
                      <p className="text-xs text-slate-400">No flat or entry detail rows.</p>
                    ) : null}
                  </div>
                </details>
              );
            })}
          </div>
        )}
      </Card>

      {!baseline ? (
        <CollapsibleCard
          title="Claims in this bill"
          subtitle={`${billClaims.length} claim line${billClaims.length === 1 ? "" : "s"} · tap to review or remove`}
          badge={String(billClaims.length)}
          defaultOpen={false}
        >
          {billClaims.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 px-4 py-8 text-center">
              <p className="text-sm font-semibold text-slate-500">No claims yet</p>
              <p className="mt-1 text-xs text-slate-400">Add work or claim pending stages to bill.</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {billClaims.map((c) => {
                const e = entryById.get(c.entry_id);
                const item = model.items.find((m) => m.item.id === c.item_id)?.item;
                const stage = model.rows.find((r) => r.stage.id === c.stage_id)?.stage;
                const site = c.location_id ? locName.get(c.location_id) ?? "Site" : "RA-01 baseline";
                return (
                  <div key={c.id} className="rounded-2xl border border-slate-200 bg-white p-3.5 text-xs">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900">
                          {site} · {item?.code}
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          {stage?.percent_label} {stage ? stageShortLabel(stage) : ""}
                          {item ? ` · ${shortTitle(item)}` : ""}
                        </p>
                        <p className="mt-1 text-[11px] text-slate-400">
                          Work date {prettyDate(c.work_date ?? e?.work_date ?? null)} · Qty {plainMoney(c.qty, 3)} {item?.uom ?? ""} · Rate {plainMoney(num(c.rate), 2)}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-sm font-bold tabular-nums text-slate-900">{inr(num(c.amount))}</p>
                        {editable ? (
                          <button
                            onClick={() => onRemoveClaim(c)}
                            className="mt-1.5 rounded-lg px-2 py-1 text-[11px] font-semibold text-red-600 active:bg-red-50"
                          >
                            Remove
                          </button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CollapsibleCard>
      ) : null}

      {!baseline ? (
        <CollapsibleCard
          title="Required documents"
          subtitle={
            requiredDocs.length === 0
              ? "No documents required for these items"
              : missing.length > 0
                ? `${missing.length} document${missing.length === 1 ? "" : "s"} still missing`
                : "All required documents attached"
          }
          badge={`${attached.length}/${requiredDocs.length} attached`}
          defaultOpen={missing.length > 0 || requiredDocs.length === 0}
        >
          {requiredDocs.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 px-4 py-8 text-center">
              <p className="text-sm font-semibold text-slate-500">No documents needed</p>
              <p className="mt-1 text-xs text-slate-400">
                No supporting documents are required for the items claimed in this bill.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {missing.length > 0 ? (
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-800">
                    Missing ({missing.length}) — upload before finalising
                  </p>
                  {viewError ? <p className="text-xs text-red-600">{viewError}</p> : null}
                  {missing.map((d) => (
                    <div
                      key={d.key}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-3.5"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-amber-900">
                          {d.label || docTypeLabel(d.doc_type)}
                        </p>
                        <p className="mt-1 truncate text-xs text-amber-800">
                          {d.site_name} · {d.item_code}
                          {d.flat_label ? ` · Flat ${d.flat_label}` : " · entry"}
                        </p>
                      </div>
                      <Button onClick={() => onUpload(d)} className="shrink-0 px-4 py-2 text-xs">
                        Upload
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="rounded-2xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800 ring-1 ring-emerald-100">
                  All required documents attached. Bill is ready to finalise.
                </p>
              )}
              {attached.length > 0 ? (
                <details className="rounded-2xl border border-slate-200">
                  <summary className="cursor-pointer list-none px-4 py-3 text-xs font-semibold text-slate-600 active:bg-slate-50 [&::-webkit-details-marker]:hidden">
                    Attached documents ({attached.length})
                  </summary>
                  <div className="space-y-2.5 border-t border-slate-100 p-4">
                    {attached.map((d) => (
                      <div key={d.key} className="flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-700">
                            {d.label || docTypeLabel(d.doc_type)}
                          </p>
                          <p className="mt-0.5 truncate text-[11px] text-slate-400">
                            {d.site_name} · {d.item_code}
                            {d.flat_label ? ` · Flat ${d.flat_label}` : ""} ·{" "}
                            {d.source === "app_form" ? "linked from app GAIL form" : "uploaded"}
                          </p>
                        </div>
                        <button
                          onClick={() => void viewDoc(d)}
                          className="shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold text-brand-700 active:bg-brand-50"
                        >
                          View
                        </button>
                      </div>
                    ))}
                  </div>
                </details>
              ) : null}
            </div>
          )}
        </CollapsibleCard>
      ) : null}

      {baseline ? (
        <Card className="space-y-2 p-4 text-xs leading-relaxed text-slate-500">
          Baseline carried into {contract.name} RA-02: measured quantity, claimed quantity and
          claimed amount per percentage stage are loaded from this printed RA-01. Unclaimed stages
          (like the final 5% closure stage) appear under Pending stage claims.
        </Card>
      ) : null}
    </div>
  );
}

function SummaryRow({
  label,
  value,
  strong,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="text-slate-500">{label}</span>
      <span
        className={
          strong
            ? "font-bold tabular-nums text-slate-900"
            : "font-semibold tabular-nums text-slate-800"
        }
      >
        {value}
      </span>
    </div>
  );
}
