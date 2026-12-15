import { useState } from "react";
import { Button, Field, Modal, inputClass } from "../ui";
import { addClaimsToOpenBill } from "../../lib/billingDb";
import {
  docTypeLabel,
  inr,
  num,
  prettyDate,
  stageShortLabel,
  type BillingBill,
  type BillingContract,
  type BillingDocumentRule,
  type PendingStageClaim,
} from "../../lib/billing";
import type { WorkLocation } from "../../lib/types";

export function PendingClaimModal({
  claim,
  contract,
  bill,
  rules,
  locations,
  profileId,
  onClose,
  onSaved,
}: {
  claim: PendingStageClaim;
  contract: BillingContract;
  bill: BillingBill;
  rules: BillingDocumentRule[];
  locations: WorkLocation[];
  profileId: string;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const [qty, setQty] = useState(String(claim.remaining));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const q = Number(qty);
  const isValid = Number.isFinite(q) && q > 0 && q <= claim.remaining + 0.0001;
  const amount = isValid ? q * num(claim.stage.payable_rate) : 0;
  const site =
    claim.entry.source === "baseline"
      ? "RA-01 baseline"
      : locations.find((l) => l.id === claim.entry.location_id)?.name ?? "—";
  const itemRules = rules.filter((r) => r.item_id === claim.item.id && r.required);

  const save = async () => {
    if (!isValid) {
      setError(`Enter a quantity between 0 and ${claim.remaining}.`);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await addClaimsToOpenBill({
        contract_key: contract.key,
        bill_id: bill.id,
        entry: claim.entry,
        stages: [{ stage: claim.stage, qty: q }],
        location_id: claim.entry.location_id,
        profileId,
      });
      await onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not add this claim.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={`Claim ${claim.stage.percent_label} · ${claim.item.code}`} onClose={onClose}>
      <div className="space-y-4">
        <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
          <p className="text-sm font-bold text-slate-900">
            {claim.item.code} — {claim.item.title}
          </p>
          <p className="mt-1 font-semibold text-brand-700">
            {claim.stage.percent_label} · {stageShortLabel(claim.stage)} — {inr(num(claim.stage.payable_rate))}
          </p>
          <p className="mt-0.5 line-clamp-2 text-[11px] text-slate-500">
            {claim.stage.description}
          </p>
          <p className="mt-1.5 text-[11px] text-slate-400">
            {site} · {claim.entry.source === "baseline" ? "Measured in RA-01" : `Work date ${prettyDate(claim.entry.work_date)}`}
            {claim.entry.remarks ? ` · ${claim.entry.remarks}` : ""}
          </p>
        </div>

        <Field
          label="Quantity to claim now"
          hint={`Available to claim: ${claim.remaining} ${claim.item.uom ?? ""} (partial claims allowed)`}
        >
          <input
            inputMode="decimal"
            value={qty}
            onChange={(e) => setQty(e.target.value)}
            className={`${inputClass} py-3 text-xl font-semibold`}
          />
        </Field>

        <div className="flex items-center justify-between rounded-xl bg-brand-50 p-3 text-sm">
          <span className="font-medium text-brand-800">Claim amount</span>
          <span className="text-lg font-bold text-brand-900">{isValid ? inr(amount) : "—"}</span>
        </div>

        {claim.stage.is_retention ? (
          <p className="rounded-xl bg-amber-50 p-2.5 text-[11px] text-amber-800">
            This is the last-percentage <b>retention</b> stage. It is normally held back and paid
            when the contract is complete. Claiming it now is a manual override.
          </p>
        ) : null}

        {itemRules.length > 0 && claim.entry.source !== "baseline" ? (
          <p className="rounded-xl bg-amber-50 p-2.5 text-[11px] text-amber-800">
            Documents are checked on the bill:{" "}
            {itemRules.map((r) => r.label || docTypeLabel(r.doc_type)).join(", ")}.
          </p>
        ) : null}

        {error ? (
          <p className="rounded-xl bg-red-50 p-2.5 text-sm font-medium text-red-700">{error}</p>
        ) : null}

        <div className="flex gap-2">
          <Button variant="secondary" onClick={onClose} disabled={saving} className="flex-1 py-3">
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={saving || !isValid} className="flex-1 py-3">
            {saving ? "Adding…" : "Add claim to draft"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
