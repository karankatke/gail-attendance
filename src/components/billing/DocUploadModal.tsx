import { useEffect, useRef, useState } from "react";
import { Button, Field, Modal, inputClass } from "../ui";
import { uploadBillingDocument } from "../../lib/billingDb";
import { docTypeLabel, type BillingContract, type RequiredDoc } from "../../lib/billing";
import { todayISO } from "../../lib/dates";

export function DocUploadModal({
  doc,
  contract,
  profileId,
  onClose,
  onSaved,
}: {
  doc: RequiredDoc;
  contract: BillingContract;
  profileId: string;
  onClose: () => void;
  onSaved: () => Promise<void> | void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [signedDate, setSignedDate] = useState(todayISO());
  const [notes, setNotes] = useState("");
  const [siteWide, setSiteWide] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    if (file.type.startsWith("image/")) {
      const url = URL.createObjectURL(file);
      setPreview(url);
      return () => URL.revokeObjectURL(url);
    }
    setPreview(null);
  }, [file]);

  const allowSiteWide = doc.scope === "entry" && !doc.flat_id && !!doc.work_entry_id;

  const save = async () => {
    if (!file) {
      setError("Take a photo or choose a PDF/image first.");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await uploadBillingDocument({
        contract_key: contract.key,
        doc_type: doc.doc_type,
        location_id: doc.location_id,
        item_id: siteWide ? null : doc.item_id,
        work_entry_id: siteWide ? null : doc.work_entry_id,
        flat_id: doc.flat_id,
        file,
        signed_date: signedDate || null,
        notes: notes.trim() || null,
        profileId,
      });
      await onSaved();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not upload the document.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal title={docTypeLabel(doc.doc_type)} onClose={onClose}>
      <div className="space-y-4">
        <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
          <p className="text-sm font-bold text-slate-900">{doc.label || docTypeLabel(doc.doc_type)}</p>
          <p className="mt-0.5">
            {doc.site_name} · {doc.item_code} — {doc.item_title}
            {doc.flat_label ? ` · Flat ${doc.flat_label}` : ""}
          </p>
        </div>

        <div
          className="flex min-h-[180px] items-center justify-center overflow-hidden rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50"
        >
          {preview ? (
            <img src={preview} alt="Document preview" className="max-h-[42vh] w-full object-contain" />
          ) : file ? (
            <div className="p-5 text-center text-xs text-slate-500">
              <p className="font-semibold text-slate-700">{file.name}</p>
              <p className="mt-1">PDF ready to upload</p>
            </div>
          ) : (
            <div className="p-6 text-center">
              <p className="text-sm font-semibold text-slate-700">No file selected</p>
              <p className="mt-1 text-xs text-slate-400">Photo or PDF — signed copy preferred</p>
            </div>
          )}
        </div>

        <input
          ref={fileRef}
          type="file"
          accept="image/*,application/pdf"
          className="hidden"
          onChange={(e) => {
            setFile(e.target.files?.[0] ?? null);
            e.target.value = "";
          }}
        />
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" onClick={() => fileRef.current?.click()} disabled={saving} className="py-3">
            {file ? "Change file" : "Take photo / choose file"}
          </Button>
          <Button
            variant="ghost"
            onClick={() => setFile(null)}
            disabled={saving || !file}
            className="py-3 text-xs"
          >
            Clear
          </Button>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Signed date">
            <input
              type="date"
              value={signedDate}
              onChange={(e) => setSignedDate(e.target.value)}
              className={`${inputClass} py-2.5`}
            />
          </Field>
          <Field label="Note (optional)">
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className={`${inputClass} py-2.5`}
              placeholder="e.g. signed by GAIL engineer"
            />
          </Field>
        </div>

        {allowSiteWide ? (
          <label className="flex items-start gap-2 rounded-xl bg-sky-50 p-3 text-xs text-sky-900">
            <input
              type="checkbox"
              checked={siteWide}
              onChange={(e) => setSiteWide(e.target.checked)}
              className="mt-0.5 h-4 w-4"
            />
            <span>
              Reuse for every <b>{docTypeLabel(doc.doc_type)}</b> requirement at this site.
              <span className="block text-[10px] text-sky-700">
                Covers other entries at {doc.site_name} that need the same document.
              </span>
            </span>
          </label>
        ) : null}

        {doc.flat_label ? (
          <p className="text-[11px] text-slate-400">
            This document is stored against flat {doc.flat_label}.
          </p>
        ) : null}

        {error ? (
          <p className="rounded-xl bg-red-50 p-2.5 text-sm font-medium text-red-700">{error}</p>
        ) : null}

        <div className="flex gap-2">
          <Button variant="secondary" onClick={onClose} disabled={saving} className="flex-1 py-3">
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={saving || !file} className="flex-[1.4] py-3">
            {saving ? "Uploading…" : "Save document"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
