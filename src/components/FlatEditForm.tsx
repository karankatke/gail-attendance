import { useState } from "react";
import { Button, Field, Modal, inputClass } from "./ui";
import { deleteSiteFlat, updateSiteFlat } from "../lib/db";
import { CONNECTION_TYPES } from "../lib/connection";
import { WORK_SCOPES } from "../lib/work";
import type { ConnectionType, SiteFlat, WorkScope } from "../lib/types";

/** Edit (or delete) a flat a supervisor added by hand. */
export function FlatEditForm({
  flat,
  hasRecord,
  onClose,
  onSaved,
}: {
  flat: SiteFlat;
  hasRecord: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [flatNumber, setFlatNumber] = useState(flat.flat_number);
  const [bpNumber, setBpNumber] = useState(flat.bp_number ?? "");
  const [consumerName, setConsumerName] = useState(flat.consumer_name ?? "");
  const [connectionType, setConnectionType] = useState<ConnectionType | null>(
    flat.connection_type,
  );
  const [workScope, setWorkScope] = useState<WorkScope>(flat.work_scope);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    const num = flatNumber.trim().toUpperCase();
    if (!num) {
      setError("Enter the flat number.");
      return;
    }
    const tower = num.match(/^[A-Z]/)?.[0] ?? null;
    const digits = Number(num.replace(/\D/g, ""));
    setBusy(true);
    setError(null);
    try {
      await updateSiteFlat(flat.id, {
        flat_number: num,
        flat_key: num.replace(/[^A-Z0-9]/g, ""),
        tower,
        floor: Number.isFinite(digits) && digits > 0 ? Math.floor(digits / 100) : null,
        bp_number: bpNumber.trim() || null,
        consumer_name: consumerName.trim() || null,
        connection_type: connectionType,
        work_scope: workScope,
      });
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save the flat");
      setBusy(false);
    }
  };

  const remove = async () => {
    if (hasRecord) return;
    setBusy(true);
    setError(null);
    try {
      await deleteSiteFlat(flat.id);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete the flat");
      setBusy(false);
    }
  };

  return (
    <Modal title="Edit flat" onClose={onClose}>
      <div className="space-y-4">
        <Field label="Flat number" hint="e.g. B-1901">
          <input value={flatNumber} onChange={(e) => setFlatNumber(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Consumer name (optional)">
          <input value={consumerName} onChange={(e) => setConsumerName(e.target.value)} className={inputClass} />
        </Field>
        <Field label="BP number (optional)">
          <input value={bpNumber} onChange={(e) => setBpNumber(e.target.value)} className={inputClass} />
        </Field>
        <Field
          label="Connection type"
          hint="Keep the site default unless this is a shop or an industrial unit."
        >
          <select
            value={connectionType ?? ""}
            onChange={(e) =>
              setConnectionType((e.target.value || null) as ConnectionType | null)
            }
            className={inputClass}
          >
            <option value="">Site default</option>
            {CONNECTION_TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </Field>
        <Field
          label="Our work at this flat"
          hint="Conversion only means the GI/MLC piping and meter are already installed by someone else."
        >
          <div className="grid grid-cols-2 gap-2">
            {WORK_SCOPES.map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setWorkScope(s.id)}
                className={`rounded-xl border-2 px-2 py-3 text-xs font-semibold ${
                  workScope === s.id
                    ? "border-brand-600 bg-brand-50 text-brand-700"
                    : "border-slate-200 bg-white text-slate-600 active:bg-slate-50"
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </Field>

        {hasRecord ? (
          <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800">
            This flat already has meter details. Remove the meter record before deleting the flat.
          </p>
        ) : null}

        {confirmDelete ? (
          <div className="rounded-xl border border-red-200 bg-red-50 p-3">
            <p className="text-sm text-red-800">
              Delete flat {flat.flat_number}? This cannot be undone.
            </p>
            <div className="mt-2 flex gap-2">
              <Button variant="secondary" onClick={() => setConfirmDelete(false)} className="flex-1">
                Cancel
              </Button>
              <Button variant="danger" onClick={remove} disabled={busy} className="flex-1">
                {busy ? "Deleting…" : "Delete"}
              </Button>
            </div>
          </div>
        ) : null}

        {error ? <p className="rounded-xl bg-red-50 p-2.5 text-sm text-red-700">{error}</p> : null}

        <Button onClick={save} disabled={busy} className="w-full">
          {busy ? "Saving…" : "Save changes"}
        </Button>
        {!confirmDelete ? (
          <Button
            variant="ghost"
            onClick={() => setConfirmDelete(true)}
            disabled={busy || hasRecord}
            className="w-full text-red-600"
          >
            Delete flat
          </Button>
        ) : null}
      </div>
    </Modal>
  );
}
