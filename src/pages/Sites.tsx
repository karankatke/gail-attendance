import { useState } from "react";
import { Button, Card, Empty, Field, Modal, Spinner, inputClass } from "../components/ui";
import { insertRow, removeRow, updateRow } from "../lib/db";
import { CONNECTION_TYPES, connectionBadge, connectionLabel } from "../lib/connection";
import type { ConnectionType, WorkLocation } from "../lib/types";

export function SitesSection({
  sites,
  loading,
  onRefetch,
}: {
  sites: WorkLocation[];
  loading: boolean;
  onRefetch: () => Promise<void> | void;
}) {
  const [editing, setEditing] = useState<WorkLocation | "new" | null>(null);

  return (
    <div className="space-y-3">
      <Button onClick={() => setEditing("new")} className="w-full">
        + Add site
      </Button>

      {loading ? (
        <Spinner />
      ) : sites.length === 0 ? (
        <Empty title="No sites yet" hint="Add the locations where work happens." />
      ) : (
        <div className="space-y-2">
          {sites.map((l) => (
            <Card key={l.id} className="p-3">
              <button onClick={() => setEditing(l)} className="flex w-full items-center justify-between text-left">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="truncate font-semibold text-slate-900">{l.name}</p>
                    <span
                      className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${connectionBadge(
                        l.connection_type,
                      )}`}
                    >
                      {connectionLabel(l.connection_type)}
                    </span>
                  </div>
                  {l.address ? <p className="truncate text-xs text-slate-500">{l.address}</p> : null}
                  {!l.active ? (
                    <p className="text-[10px] font-medium text-slate-400">inactive</p>
                  ) : null}
                </div>
                <span className="text-slate-300">›</span>
              </button>
            </Card>
          ))}
        </div>
      )}

      {editing ? (
        <SiteForm
          site={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            await onRefetch();
          }}
        />
      ) : null}
    </div>
  );
}

function SiteForm({
  site,
  onClose,
  onSaved,
}: {
  site: WorkLocation | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(site?.name ?? "");
  const [address, setAddress] = useState(site?.address ?? "");
  const [connectionType, setConnectionType] = useState<ConnectionType>(
    site?.connection_type ?? "domestic",
  );
  const [active, setActive] = useState(site?.active ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (!name.trim()) {
      setError("Name is required.");
      return;
    }
    setBusy(true);
    setError(null);
    const payload = {
      name: name.trim(),
      address: address.trim() || null,
      connection_type: connectionType,
      active,
    };
    try {
      if (site) await updateRow("locations", site.id, payload);
      else await insertRow("locations", payload);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save");
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!site) return;
    setBusy(true);
    try {
      await removeRow("locations", site.id);
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete");
      setBusy(false);
    }
  };

  return (
    <Modal title={site ? "Edit site" : "Add site"} onClose={onClose}>
      <div className="space-y-4">
        <Field label="Site name">
          <input value={name} onChange={(e) => setName(e.target.value)} className={inputClass} placeholder="e.g. Site A / Kothrud plot" />
        </Field>
        <Field label="Address (optional)">
          <input value={address} onChange={(e) => setAddress(e.target.value)} className={inputClass} placeholder="Address or landmark" />
        </Field>
        <Field
          label="Site type"
          hint="The default for every connection here. You can still override it on an individual flat."
        >
          <div className="grid grid-cols-3 gap-2">
            {CONNECTION_TYPES.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setConnectionType(t.id)}
                className={`rounded-xl border-2 px-2 py-2.5 text-xs font-semibold ${
                  connectionType === t.id
                    ? "border-brand-600 bg-brand-50 text-brand-700"
                    : "border-slate-200 bg-white text-slate-600 active:bg-slate-50"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </Field>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4" />
          <span className="text-sm text-slate-700">Active</span>
        </label>
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
        <div className="flex gap-2">
          <Button onClick={save} disabled={busy} className="flex-1">
            {busy ? "Saving…" : "Save"}
          </Button>
          {site ? (
            <Button variant="danger" onClick={remove} disabled={busy}>
              Delete
            </Button>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}
