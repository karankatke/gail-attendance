import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, Card, CollapsibleCard, Empty, Modal, Spinner } from "../components/ui";
import { QuickAddModal } from "../components/billing/QuickAddModal";
import { PendingClaimModal } from "../components/billing/PendingClaimModal";
import { DocUploadModal } from "../components/billing/DocUploadModal";
import { BillView } from "../components/billing/BillView";
import { BillingSiteCard } from "../components/billing/BillingSiteCard";
import { SahajTracker } from "../components/billing/SahajTracker";
import { useTable } from "../hooks/useTable";
import { useAuth } from "../context/AuthContext";
import { useBackLayer } from "../lib/back";
import {
  billingSync,
  closePeriodNow,
  deleteClaimLine,
  finaliseBillDb,
  markBillSentDb,
  addBillSite,
  removeBillSite,
  saveBlob,
  setBillExcelPath,
  uploadExportFile,
} from "../lib/billingDb";
import { suggestionsForSite, type SiteWorkSuggestion } from "../lib/billingSiteSuggestions";
import {
  computeBillModel,
  inr,
  num,
  pendingStageClaims,
  plainMoney,
  prettyPeriod,
  requiredDocsForBill,
  shortTitle,
  stageShortLabel,
  statusTone,
  type BillingBill,
  type BillingBillSite,
  type BillingClaimLine,
  type BillingContract,
  type BillingDocument,
  type BillingDocumentRule,
  type BillingItem,
  type BillingOpeningRow,
  type BillingOpeningStage,
  type BillingSiteAlias,
  type BillingStage,
  type BillingWorkEntry,
  type BillModel,
  type PendingStageClaim,
  type RequiredDoc,
} from "../lib/billing";
import {
  annexurePdfName,
  annexureZipName,
  buildBillAnnexure,
} from "../lib/billingAnnexure";
import { billingWorkbookName, buildBillingWorkbook } from "../lib/billingExcel";
import { buildSahajZip, sahajZipName } from "../lib/billingSahaj";
import {
  resolveBillFlats,
  type SahajAssignment,
  type SahajTrackerRow,
} from "../lib/sahajFlats";
import type { MeterRecord, SiteFlat, WorkLocation } from "../lib/types";

function istToday(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

export function BillingPage() {
  const { profile } = useAuth();
  const { rows: contracts, loading: lContracts } = useTable<BillingContract>("billing_contracts");
  const { rows: items, loading: lItems } = useTable<BillingItem>("billing_items");
  const { rows: stages, loading: lStages } = useTable<BillingStage>("billing_stages");
  const { rows: openingStages, loading: lOpening } = useTable<BillingOpeningStage>("billing_opening_stages");
  const { rows: bills, loading: lBills, refetch: refetchBills } = useTable<BillingBill>("billing_bills");
  const { rows: entries, loading: lEntries, refetch: refetchEntries } = useTable<BillingWorkEntry>("billing_work_entries");
  const { rows: claimLines, loading: lClaims, refetch: refetchClaims } = useTable<BillingClaimLine>("billing_claim_lines");
  const { rows: rules, loading: lRules } = useTable<BillingDocumentRule>("billing_document_rules");
  const { rows: documents, loading: lDocs, refetch: refetchDocs } = useTable<BillingDocument>("billing_documents");
  const { rows: openingRows, loading: lOpeningRows } = useTable<BillingOpeningRow>("billing_opening_rows");
  const { rows: siteAliases, loading: lAliases } = useTable<BillingSiteAlias>("billing_site_aliases");
  const { rows: billSites, loading: lBillSites, refetch: refetchBillSites } = useTable<BillingBillSite>("billing_bill_sites");
  const { rows: locations, loading: lLocations } = useTable<WorkLocation>("locations", { orderColumn: "name" });
  const { rows: flats, loading: lFlats } = useTable<SiteFlat>("site_flats");
  const { rows: records, loading: lRecords } = useTable<MeterRecord>("meter_records");
  const {
    rows: sahajAssignments,
    loading: lSahajAssignments,
    refetch: refetchSahajAssignments,
  } = useTable<SahajAssignment>("sahaj_assignments");
  const {
    rows: sahajTracker,
    loading: lSahajTracker,
    refetch: refetchSahajTracker,
  } = useTable<SahajTrackerRow>("sahaj_tracker");

  const [contractKey, setContractKey] = useState("amar_katke_lmc");
  const [sahajOpen, setSahajOpen] = useState(false);
  const [viewBillId, setViewBillId] = useState<string | null>(null);
  const [quickAdd, setQuickAdd] = useState(false);
  const [quickAddSiteId, setQuickAddSiteId] = useState<string | null>(null);
  const [quickAddBillId, setQuickAddBillId] = useState<string | null>(null);
  const [sitePickerOpen, setSitePickerOpen] = useState(false);
  const [sitePickerBillId, setSitePickerBillId] = useState<string | null>(null);
  const [pendingClaim, setPendingClaim] = useState<PendingStageClaim | null>(null);
  const [uploadDoc, setUploadDoc] = useState<RequiredDoc | null>(null);
  const [confirmFinalise, setConfirmFinalise] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(true);
  const [autoRunning, setAutoRunning] = useState(false);
  const autoTriedRef = useRef<Set<string>>(new Set());

  useBackLayer(!!viewBillId, () => setViewBillId(null));
  useBackLayer(sahajOpen, () => setSahajOpen(false));

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await billingSync();
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Could not sync billing periods.");
      } finally {
        if (!cancelled) {
          setSyncing(false);
          await refetchBills();
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refetchBills]);

  const refreshAll = useCallback(async () => {
    await Promise.all([
      refetchBills(),
      refetchEntries(),
      refetchClaims(),
      refetchDocs(),
      refetchBillSites(),
    ]);
  }, [refetchBills, refetchEntries, refetchClaims, refetchDocs, refetchBillSites]);

  const orderedContracts = useMemo(
    () =>
      [...contracts].sort((a, b) => {
        if (a.key === "amar_katke_lmc" && b.key !== "amar_katke_lmc") return -1;
        if (b.key === "amar_katke_lmc" && a.key !== "amar_katke_lmc") return 1;
        return a.name.localeCompare(b.name);
      }),
    [contracts],
  );
  const contract = orderedContracts.find((c) => c.key === contractKey) ?? orderedContracts[0] ?? null;

  const loading =
    lContracts || lItems || lStages || lOpening || lBills || lEntries || lClaims || lRules || lDocs ||
    lOpeningRows || lAliases || lBillSites || lLocations || lFlats || lRecords ||
    lSahajAssignments || lSahajTracker || syncing;

  const refreshSahaj = useCallback(async () => {
    await Promise.all([refetchSahajAssignments(), refetchSahajTracker()]);
  }, [refetchSahajAssignments, refetchSahajTracker]);

  const contractBills = useMemo(
    () =>
      contract
        ? bills.filter((b) => b.contract_key === contract.key).sort((a, b) => b.ra_seq - a.ra_seq)
        : [],
    [bills, contract],
  );
  const openBill = contractBills.find((b) => b.status === "open") ?? null;
  const readyBills = contractBills.filter((b) => b.status === "ready").sort((a, b) => a.ra_seq - b.ra_seq);

  const sahajForBill = useCallback(
    (bill: BillingBill) => {
      if (!contract) return undefined;
      return {
        flats: resolveBillFlats({
          contract,
          bill,
          claimLines,
          entries,
          locations,
          siteAliases,
          flats,
          records,
          openingRows,
        }),
        assignedBps: sahajAssignments.map((a) => a.bp_number),
        tracker: sahajTracker,
      };
    },
    [
      contract,
      claimLines,
      entries,
      locations,
      siteAliases,
      flats,
      records,
      openingRows,
      sahajAssignments,
      sahajTracker,
    ],
  );

  const models = useMemo(() => {
    const map = new Map<string, BillModel>();
    if (!contract) return map;
    for (const b of contractBills) {
      map.set(
        b.id,
        computeBillModel({
          contract,
          bill: b,
          items,
          stages,
          openingStages,
          bills,
          entries,
          claimLines,
        }),
      );
    }
    return map;
  }, [contract, contractBills, items, stages, openingStages, bills, entries, claimLines]);

  const requiredDocsByBill = useMemo(() => {
    const map = new Map<string, RequiredDoc[]>();
    if (!contract) return map;
    for (const b of contractBills) {
      if (b.ra_seq === 1) {
        map.set(b.id, []);
        continue;
      }
      map.set(
        b.id,
        requiredDocsForBill({
          bill: b,
          contractKey: contract.key,
          rules,
          claimLines,
          entries,
          items,
          locations,
          documents,
          siteAliases,
          flats,
          records,
        }),
      );
    }
    return map;
  }, [contract, contractBills, rules, claimLines, entries, items, locations, documents, siteAliases, flats, records]);

  const pending = useMemo(() => {
    if (!contract) return [];
    return pendingStageClaims({
      contractKey: contract.key,
      entries,
      claimLines,
      items,
      stages,
      openingStages,
    }).sort(
      (a, b) =>
        (a.item.sort_order ?? 0) - (b.item.sort_order ?? 0) ||
        (a.stage.sort_order ?? 0) - (b.stage.sort_order ?? 0),
    );
  }, [contract, entries, claimLines, items, stages, openingStages]);

  const deferredClaims = useMemo(() => {
    if (!contract) return [];
    return items
      .filter(
        (i) =>
          i.contract_key === contract.key &&
          i.claim_timing === "contract_end" &&
          num(i.contract_end_qty) > 0,
      )
      .map((item) => {
        const itemStages = stages
          .filter((s) => s.item_id === item.id && s.active !== false)
          .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
        const qty = num(item.contract_end_qty);
        const amount = itemStages.reduce((sum, s) => sum + qty * num(s.payable_rate), 0);
        return {
          item,
          stages: itemStages,
          qty,
          amount,
          note: item.contract_end_note ?? "",
        };
      })
      .sort((a, b) => (a.item.sort_order ?? 0) - (b.item.sort_order ?? 0));
  }, [contract, items, stages]);

  // When a period closes, the ready bill's draft workbook is built automatically
  // in the background the first time the owner opens Billing (or immediately
  // after finalise). Also keeps the stored export current for archive.
  useEffect(() => {
    if (!contract || loading || autoRunning) return;
    const target = readyBills.find(
      (b) => !b.excel_generated_at && !autoTriedRef.current.has(b.id),
    );
    if (!target) return;
    const model = models.get(target.id);
    if (!model) return;
    autoTriedRef.current.add(target.id);
    setAutoRunning(true);
    (async () => {
      try {
        const docs = requiredDocsByBill.get(target.id) ?? [];
        const blob = await buildBillingWorkbook({
          contract,
          bill: target,
          bills,
          model,
          allItems: items,
          allStages: stages,
          entries,
          claimLines,
          locations,
          siteAliases,
          requiredDocs: docs,
          sahaj: sahajForBill(target),
        });
        const name = billingWorkbookName(contract, target);
        const path = await uploadExportFile(contract.key, target, name, blob, blob.type);
        await setBillExcelPath(target.id, path, new Date().toISOString());
        await refetchBills();
      } catch {
        // A manual download / finalise will regenerate anyway.
      } finally {
        setAutoRunning(false);
      }
    })();
  }, [
    contract, loading, autoRunning, readyBills, models, requiredDocsByBill, bills, items, stages,
    entries, claimLines, locations, siteAliases, refetchBills, sahajForBill,
  ]);

  const selectedBill = viewBillId ? contractBills.find((b) => b.id === viewBillId) ?? null : null;
  const selectedModel = selectedBill ? models.get(selectedBill.id) ?? null : null;
  const selectedDocs = selectedBill ? requiredDocsByBill.get(selectedBill.id) ?? [] : [];

  const openModel = openBill ? models.get(openBill.id) ?? null : null;
  const openDocs = openBill ? requiredDocsByBill.get(openBill.id) ?? [] : [];
  const openClaims = openBill ? claimLines.filter((c) => c.bill_id === openBill.id) : [];

  const sortSites = useCallback(
    (list: BillingBillSite[]) =>
      [...list].sort((a, b) => {
        const la = locations.find((l) => l.id === a.location_id)?.name ?? "";
        const lb = locations.find((l) => l.id === b.location_id)?.name ?? "";
        return la.localeCompare(lb);
      }),
    [locations],
  );
  const sitesForBill = useCallback(
    (billId: string) => sortSites(billSites.filter((s) => s.bill_id === billId)),
    [billSites, sortSites],
  );
  const openBillSites = useMemo(
    () => (openBill ? sitesForBill(openBill.id) : []),
    [openBill, sitesForBill],
  );
  const quickAddBill =
    (quickAddBillId ? contractBills.find((b) => b.id === quickAddBillId) : null) ?? openBill ?? null;
  const sitePickerBill = sitePickerBillId
    ? contractBills.find((b) => b.id === sitePickerBillId) ?? null
    : null;
  const siteSuggestionsByLocation = useMemo(() => {
    const map = new Map<string, SiteWorkSuggestion[]>();
    if (!contract || contract.key !== "amar_katke_lmc") return map;
    for (const loc of locations) {
      if (!loc.active) continue;
      const alias =
        siteAliases.find((a) => a.contract_key === contract.key && a.location_id === loc.id)?.alias ??
        loc.name;
      map.set(
        loc.id,
        suggestionsForSite({
          contractKey: contract.key,
          locationId: loc.id,
          locationName: loc.name,
          alias,
          items,
          stages,
          flats,
          records,
          openingRows,
          entries,
        }),
      );
    }
    return map;
  }, [contract, locations, siteAliases, items, stages, flats, records, openingRows, entries]);
  const buildModelArgs = (bill: BillingBill) => ({
    contract: contract!,
    bill,
    bills,
    model: models.get(bill.id)!,
    allItems: items,
    allStages: stages,
    entries,
    claimLines,
    locations,
    siteAliases,
    requiredDocs: requiredDocsByBill.get(bill.id) ?? [],
    sahaj: sahajForBill(bill),
  });

  const downloadExcel = async (bill: BillingBill) => {
    if (!contract || busy) return;
    setBusy("excel");
    setError(null);
    try {
      const blob = await buildBillingWorkbook(buildModelArgs(bill));
      saveBlob(blob, billingWorkbookName(contract, bill));
      void uploadExportFile(contract.key, bill, billingWorkbookName(contract, bill), blob, blob.type)
        .then((path) => setBillExcelPath(bill.id, path, new Date().toISOString()))
        .catch(() => undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not build the Excel bill.");
    } finally {
      setBusy(null);
    }
  };

  const downloadAnnexure = async (bill: BillingBill) => {
    if (!contract || busy) return;
    setBusy("pdf");
    setError(null);
    try {
      const docs = requiredDocsByBill.get(bill.id) ?? [];
      const ann = await buildBillAnnexure({ contract, bill, requiredDocs: docs });
      saveBlob(ann.pdf, annexurePdfName(contract, bill));
      if (ann.skipped.length > 0) {
        setNotice(`Annexure built with ${ann.skipped.length} file(s) skipped (see ZIP index).`);
      }
      void uploadExportFile(contract.key, bill, annexurePdfName(contract, bill), ann.pdf, "application/pdf").catch(() => undefined);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not build the annexure PDF.");
    } finally {
      setBusy(null);
    }
  };

  const downloadZip = async (bill: BillingBill) => {
    if (!contract || busy) return;
    setBusy("zip");
    setError(null);
    try {
      const docs = requiredDocsByBill.get(bill.id) ?? [];
      const ann = await buildBillAnnexure({ contract, bill, requiredDocs: docs });
      saveBlob(ann.zip, annexureZipName(contract, bill));
      if (ann.skipped.length > 0) {
        setNotice(`ZIP built; ${ann.skipped.length} annexure item(s) skipped: ${ann.skipped.slice(0, 2).join("; ")}`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not build the documents ZIP.");
    } finally {
      setBusy(null);
    }
  };

  const downloadSahajZip = async (bill: BillingBill) => {
    if (!contract || busy) return;
    setBusy("sahaj");
    setError(null);
    setNotice(null);
    try {
      const rows = resolveBillFlats({
        contract,
        bill,
        claimLines,
        entries,
        locations,
        siteAliases,
        flats,
        records,
        openingRows,
      });
      if (rows.length === 0) {
        setError(
          `No flats found in ${bill.ra_no}. The Sahaj ZIP includes only flat-based work in the bill.`,
        );
        return;
      }
      const res = await buildSahajZip(rows);
      saveBlob(res.blob, sahajZipName(contract, bill));
      const parts = [
        `${res.included} file${res.included === 1 ? "" : "s"} included from ${res.totalFlats} flat${res.totalFlats === 1 ? "" : "s"}`,
      ];
      if (res.missingMeter) parts.push(`${res.missingMeter} meter photo${res.missingMeter === 1 ? "" : "s"} missing`);
      if (res.missingForm) parts.push(`${res.missingForm} JMR scan${res.missingForm === 1 ? "" : "s"} missing`);
      if (res.missingBp) parts.push(`${res.missingBp} BP number${res.missingBp === 1 ? "" : "s"} missing`);
      setNotice(`Sahaj ZIP built: ${parts.join(" · ")}. Check INDEX.csv inside.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not build the Sahaj upload ZIP.");
    } finally {
      setBusy(null);
    }
  };

  const handleClosePeriod = async () => {
    if (!contract || !openBill || busy) return;
    if (
      typeof window !== "undefined" &&
      !window.confirm(
        `Finish ${openBill.ra_no} and open ${contract.name} RA-${String(openBill.ra_seq + 1).padStart(2, "0")} for the next 15-day period? ${openBill.ra_no} stays editable until you finalise it.`,
      )
    ) {
      return;
    }
    setBusy("close");
    setError(null);
    setNotice(null);
    try {
      await closePeriodNow(contract.key);
      await refreshAll();
      setNotice(`${openBill.ra_no} is ready for review. The next draft is open for the next 15-day period.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not finish the draft.");
    } finally {
      setBusy(null);
    }
  };

  const handleMarkSent = async (bill: BillingBill) => {
    if (busy) return;
    setBusy("sent");
    setError(null);
    try {
      await markBillSentDb(bill.id);
      await refreshAll();
      setNotice(`${bill.ra_no} marked as sent to GAIL.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not mark the bill as sent.");
    } finally {
      setBusy(null);
    }
  };

  const handleRemoveClaim = async (line: BillingClaimLine) => {
    if (busy) return;
    if (typeof window !== "undefined" && !window.confirm("Remove this claim from the draft?")) return;
    setBusy("remove");
    setError(null);
    try {
      await deleteClaimLine(line.id);
      await refreshAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove the claim.");
    } finally {
      setBusy(null);
    }
  };

  const handleAddBillSite = async (bill: BillingBill, locationId: string) => {
    if (!contract || !profile || busy) return;
    setBusy("site");
    setError(null);
    try {
      await addBillSite({
        contractKey: contract.key,
        billId: bill.id,
        locationId,
        profileId: profile.id,
      });
      await refreshAll();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not add the site to this bill.");
    } finally {
      setBusy(null);
    }
  };

  const handleRemoveBillSite = async (bill: BillingBill, bs: BillingBillSite, siteName: string) => {
    if (!contract || busy) return;
    const hasClaims = claimLines.some(
      (c) =>
        c.bill_id === bill.id &&
        (c.location_id === bs.location_id ||
          (!c.location_id &&
            entries.some((e) => e.id === c.entry_id && e.location_id === bs.location_id))),
    );
    if (hasClaims) {
      setError(`Remove the claims at ${siteName} from ${bill.ra_no} before removing the site.`);
      return;
    }
    if (
      typeof window !== "undefined" &&
      !window.confirm(`Remove ${siteName} from ${bill.ra_no}?`)
    ) {
      return;
    }
    setBusy("site");
    setError(null);
    try {
      await removeBillSite(bs.id);
      await refreshAll();
      setNotice(`${siteName} removed from ${bill.ra_no}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not remove the site.");
    } finally {
      setBusy(null);
    }
  };

  const doFinalise = async () => {
    if (!contract || !selectedBill || !selectedModel || !profile || busy) return;
    if (selectedBill.status !== "ready") return;
    const docs = requiredDocsByBill.get(selectedBill.id) ?? [];
    if (docs.some((d) => !d.satisfied)) {
      setError("Some required documents are missing.");
      return;
    }
    setBusy("finalise");
    setError(null);
    setNotice(null);
    try {
      const totals = selectedModel.totals;
      const submission = istToday();
      const invoice_no = `${contract.aop_invoice_prefix ?? "AK/GGL/RA-"}${String(selectedBill.ra_seq).padStart(2, "0")}`;
      const gst_invoice_no = `${contract.gst_invoice_prefix ?? "GG/RA-"}${String(selectedBill.ra_seq).padStart(2, "0")}`;
      const snapshot = {
        ra_no: selectedBill.ra_no,
        finalised_at: new Date().toISOString(),
        totals,
        items: selectedModel.items
          .filter((m) => m.M !== 0 || m.hasActivity)
          .map((m) => ({
            code: m.item.code,
            title: m.item.title,
            C: m.C,
            H: m.H,
            L: m.L,
            M: m.M,
            N: m.N,
            stages: m.rows.map((r) => ({
              code: r.stage.code,
              percent: r.stage.percent,
              C: r.C,
              I: r.I,
              J: r.J,
              K: r.K,
              L: r.L,
              M: r.M,
              N: r.N,
            })),
          })),
        documents: {
          required: docs.length,
          attached: docs.filter((d) => d.satisfied).length,
        },
      };
      const updated = await finaliseBillDb({
        bill: selectedBill,
        totals,
        snapshot,
        submission_date: submission,
        invoice_no,
        gst_invoice_no,
        profileId: profile.id,
      });
      // Build and store final files. Never block finalisation if a build fails.
      try {
        const workbook = await buildBillingWorkbook({
          ...buildModelArgs(updated),
          model: selectedModel,
          requiredDocs: docs,
          bill: updated,
        });
        const wbName = billingWorkbookName(contract, updated);
        const path = await uploadExportFile(
          contract.key,
          updated,
          wbName,
          workbook,
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        );
        await setBillExcelPath(updated.id, path, new Date().toISOString());
        const ann = await buildBillAnnexure({ contract, bill: updated, requiredDocs: docs });
        await uploadExportFile(contract.key, updated, annexurePdfName(contract, updated), ann.pdf, "application/pdf");
        await uploadExportFile(contract.key, updated, annexureZipName(contract, updated), ann.zip, "application/zip");
      } catch {
        // Downloads in Bill view regenerate from live data anyway.
      }
      setConfirmFinalise(false);
      await refreshAll();
      setNotice(
        `${selectedBill.ra_no} finalised. Excel, annexure PDF and documents ZIP are ready to download.`,
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not finalise the bill.");
    } finally {
      setBusy(null);
    }
  };

  const renderBillSitesCard = (
    bill: BillingBill,
    sites: BillingBillSite[],
    billClaims: BillingClaimLine[],
  ) => {
    const amounts = new Map<string, { count: number; amount: number }>();
    for (const c of billClaims) {
      if (!c.location_id) continue;
      const cur = amounts.get(c.location_id) ?? { count: 0, amount: 0 };
      cur.count += 1;
      cur.amount += num(c.amount);
      amounts.set(c.location_id, cur);
    }
    const openSitePicker = () => {
      setSitePickerBillId(bill.id);
      setSitePickerOpen(true);
    };
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3 px-0.5">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Sites in this bill
            </p>
            <p className="mt-0.5 text-xs text-slate-400">
              {sites.length === 0
                ? `Add a site to start ${bill.ra_no}`
                : `${sites.length} site${sites.length === 1 ? "" : "s"} selected`}
            </p>
          </div>
          <Button variant="secondary" onClick={openSitePicker} className="shrink-0 px-4 py-2 text-xs">
            + Add site
          </Button>
        </div>

        {sites.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-4 py-8 text-center">
            <p className="text-sm font-bold text-slate-700">No sites selected yet</p>
            <p className="mx-auto mt-1 max-w-xs text-xs leading-relaxed text-slate-400">
              Add the sites whose work belongs to {bill.ra_no}. You will see all recorded flat
              work for each site and choose what goes into the AOP.
            </p>
            <Button variant="secondary" onClick={openSitePicker} className="mt-4 px-4 py-2 text-xs">
              + Add first site
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            {sites.map((bs, idx) => {
              const site = locations.find((l) => l.id === bs.location_id);
              if (!site || !contract) return null;
              const stats = amounts.get(site.id);
              const suggestions = siteSuggestionsByLocation.get(site.id) ?? [];
              return (
                <BillingSiteCard
                  key={bs.id}
                  bill={bill}
                  contract={contract}
                  siteId={site.id}
                  siteName={site.name}
                  index={idx}
                  claimCount={stats?.count ?? 0}
                  claimAmount={stats?.amount ?? 0}
                  suggestions={suggestions}
                  flats={flats}
                  records={records}
                  profileId={profile?.id ?? ""}
                  onAddManual={() => {
                    setQuickAddBillId(bill.id);
                    setQuickAddSiteId(site.id);
                    setQuickAdd(true);
                  }}
                  onRemove={() => void handleRemoveBillSite(bill, bs, site.name)}
                  onSaved={refreshAll}
                />
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const pendingRow = (pc: PendingStageClaim, retention: boolean) => {
    const site =
      pc.entry.source === "baseline"
        ? "RA-01 baseline"
        : locations.find((l) => l.id === pc.entry.location_id)?.name ?? "—";
    return (
      <div
        key={`${pc.entry.id}-${pc.stage.id}`}
        className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5"
      >
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-slate-900">
            {pc.item.code} · {shortTitle(pc.item)}
          </p>
          <p className="mt-1 truncate text-xs text-slate-500">
            {pc.stage.percent_label} {stageShortLabel(pc.stage)} · {site}
          </p>
          <p className="mt-0.5 text-xs font-medium tabular-nums text-slate-600">
            {plainMoney(pc.remaining, pc.remaining % 1 === 0 ? 0 : 3)} {pc.item.uom ?? ""} ·{" "}
            {inr(pc.potential)}
          </p>
        </div>
        {retention ? (
          <button
            type="button"
            onClick={() => setPendingClaim(pc)}
            disabled={!openBill}
            className="shrink-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-500 active:bg-slate-100 disabled:opacity-40"
          >
            Claim anyway
          </button>
        ) : (
          <Button
            onClick={() => setPendingClaim(pc)}
            disabled={!openBill}
            className="shrink-0 px-4 py-2 text-xs"
          >
            Claim
          </Button>
        )}
      </div>
    );
  };

  const pendingRegister = () => {
    const claimable = pending.filter((pc) => !pc.stage.is_retention);
    const held = pending.filter((pc) => pc.stage.is_retention);
    const claimableAmt = claimable.reduce((s, p) => s + p.potential, 0);
    const heldAmt = held.reduce((s, p) => s + p.potential, 0);
    const deferredAmt = deferredClaims.reduce((s, d) => s + d.amount, 0);
    const total = claimableAmt + heldAmt + deferredAmt;
    const totalLines = claimable.length + held.length + deferredClaims.length;
    const summaryParts = [
      `${inr(total)} pending`,
      claimableAmt > 0
        ? `${inr(claimableAmt)} claimable now`
        : "Nothing claimable now",
      heldAmt > 0 ? `${inr(heldAmt)} held back` : null,
      deferredAmt > 0 ? `${inr(deferredAmt)} deferred to contract end` : null,
    ].filter(Boolean);
    return (
      <CollapsibleCard
        title="Pending claims — contract end"
        subtitle={summaryParts.join(" · ")}
        badge={`${totalLines} line${totalLines === 1 ? "" : "s"}`}
        leading={
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-xs font-bold text-amber-700">
            ₹
          </span>
        }
      >
        {totalLines === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 px-4 py-8 text-center">
            <p className="text-sm font-semibold text-slate-500">Nothing pending</p>
            <p className="mt-1 text-xs text-slate-400">
              No unclaimed stages, retention or deferred items for this contract.
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            {deferredClaims.length > 0 ? (
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-violet-700">
                  Deferred to contract end · {inr(deferredAmt)} expected
                </p>
                <p className="text-xs leading-relaxed text-slate-400">
                  Keep these in view so they are claimed when the contract is closed. They are not
                  included in regular draft bills.
                </p>
                {deferredClaims.map((d) => (
                  <div
                    key={d.item.id}
                    className="rounded-2xl border border-violet-200 bg-violet-50/50 p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-violet-950">
                          {d.item.code} · {shortTitle(d.item)}
                        </p>
                        <p className="mt-1 text-xs leading-relaxed text-violet-800">
                          {d.note || "Claim at the end of the contract."}
                        </p>
                        <p className="mt-1 text-[11px] text-violet-700/80">
                          {d.stages.map((s) => s.percent_label).join(" + ")} stages ·{" "}
                          {plainMoney(d.qty, d.qty % 1 === 0 ? 0 : 3)} {d.item.uom ?? ""}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <span className="inline-flex rounded-full bg-white px-2.5 py-1 text-[10px] font-bold text-violet-700 ring-1 ring-violet-200">
                          At contract end
                        </span>
                        <p className="mt-1.5 text-sm font-bold tabular-nums text-violet-950">
                          {inr(d.amount)}
                        </p>
                        <p className="text-[10px] text-violet-700/70">expected</p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            {held.length > 0 ? (
              <div
                className={`space-y-2 ${
                  deferredClaims.length > 0 ? "border-t border-slate-100 pt-4" : ""
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-amber-700">
                  Held back — retention (last %) · {inr(heldAmt)}
                </p>
                <p className="text-xs leading-relaxed text-slate-400">
                  Normally paid at contract completion. Kept here so nothing is forgotten; use
                  Claim anyway only if you need to claim it now.
                </p>
                {held.map((pc) => pendingRow(pc, true))}
              </div>
            ) : null}

            {claimable.length > 0 ? (
              <div
                className={`space-y-2 ${
                  deferredClaims.length > 0 || held.length > 0
                    ? "border-t border-slate-100 pt-4"
                    : ""
                }`}
              >
                <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700">
                  Other unclaimed stages · {inr(claimableAmt)} claimable now
                </p>
                {claimable.map((pc) => pendingRow(pc, false))}
              </div>
            ) : null}
          </div>
        )}
      </CollapsibleCard>
    );
  };

  if (loading) return <Spinner />;
  if (!contract) return <Empty title="Billing not configured" hint="No billing contracts found." />;

  const noticeBanner = notice ? (
    <div className="rounded-2xl bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800 ring-1 ring-emerald-100">
      {notice}
    </div>
  ) : null;

  const contractSwitch = (
    <div className="flex gap-2">
      {orderedContracts.map((c) => (
        <button
          key={c.key}
          onClick={() => {
            setContractKey(c.key);
            setViewBillId(null);
            setNotice(null);
            setError(null);
          }}
          className={`flex-1 rounded-2xl border px-3 py-2.5 text-sm font-semibold transition ${
            c.key === contract.key
              ? "border-brand-700 bg-brand-700 text-white shadow-sm"
              : "border-slate-200 bg-white text-slate-600 active:bg-slate-50"
          }`}
        >
          {c.name}
        </button>
      ))}
    </div>
  );

  if (sahajOpen) {
    return (
      <div className="space-y-4">
        {error ? <p className="rounded-2xl bg-red-50 px-4 py-3 text-xs font-medium text-red-700 ring-1 ring-red-100">{error}</p> : null}
        <SahajTracker
          contract={contract}
          bills={contractBills}
          claimLines={claimLines}
          entries={entries}
          locations={locations}
          siteAliases={siteAliases}
          flats={flats}
          records={records}
          openingRows={openingRows}
          assignments={sahajAssignments}
          tracker={sahajTracker}
          profileId={profile?.id ?? ""}
          onRefresh={refreshSahaj}
          onBack={() => setSahajOpen(false)}
        />
      </div>
    );
  }

  if (selectedBill && selectedModel) {
    return (
      <div className="space-y-4">
        {noticeBanner}
        {error ? <p className="rounded-2xl bg-red-50 px-4 py-3 text-xs font-medium text-red-700 ring-1 ring-red-100">{error}</p> : null}
        <BillView
          key={selectedBill.id}
          contract={contract}
          bill={selectedBill}
          model={selectedModel}
          requiredDocs={selectedDocs}
          claimLines={claimLines}
          entries={entries}
          locations={locations}
          openingRows={openingRows}
          flats={flats}
          records={records}
          items={items}
          siteAliases={siteAliases}
          sitesPanel={
            selectedBill.ra_seq > 1 &&
            (selectedBill.status === "open" || selectedBill.status === "ready")
              ? renderBillSitesCard(
                  selectedBill,
                  sitesForBill(selectedBill.id),
                  claimLines.filter((c) => c.bill_id === selectedBill.id),
                )
              : undefined
          }
          onBack={() => {
            setViewBillId(null);
            setQuickAdd(false);
            setQuickAddSiteId(null);
            setQuickAddBillId(null);
          }}
          onUpload={(d) => setUploadDoc(d)}
          onRemoveClaim={(line) => void handleRemoveClaim(line)}
          onFinalise={() => setConfirmFinalise(true)}
          onMarkSent={() => void handleMarkSent(selectedBill)}
          onClosePeriod={() => void handleClosePeriod()}
          onDownloadExcel={() => void downloadExcel(selectedBill)}
          onDownloadPdf={() => void downloadAnnexure(selectedBill)}
          onDownloadZip={() => void downloadZip(selectedBill)}
          onDownloadSahaj={() => void downloadSahajZip(selectedBill)}
          onAddWork={
            selectedBill.status === "open" || selectedBill.status === "ready"
              ? () => {
                  setQuickAddBillId(selectedBill.id);
                  setQuickAddSiteId(null);
                  setQuickAdd(true);
                }
              : undefined
          }
          busy={busy}
          error={null}
        />

        {quickAdd && quickAddBill && profile ? (
          <QuickAddModal
            key={`${quickAddBill.id}-${quickAddSiteId ?? "any"}`}
            contract={contract}
            bill={quickAddBill}
            items={items}
            stages={stages}
            rules={rules}
            locations={locations}
            aliases={siteAliases}
            flats={flats}
            records={records}
            openingRows={openingRows}
            entries={entries}
            allowedSiteIds={sitesForBill(quickAddBill.id).map((s) => s.location_id)}
            initialSiteId={quickAddSiteId ?? undefined}
            profileId={profile.id}
            onClose={() => {
              setQuickAdd(false);
              setQuickAddSiteId(null);
              setQuickAddBillId(null);
            }}
            onSaved={refreshAll}
          />
        ) : null}
        {pendingClaim && openBill && profile ? (
          <PendingClaimModal
            claim={pendingClaim}
            contract={contract}
            bill={openBill}
            rules={rules}
            locations={locations}
            profileId={profile.id}
            onClose={() => setPendingClaim(null)}
            onSaved={refreshAll}
          />
        ) : null}
        {uploadDoc && profile ? (
          <DocUploadModal
            doc={uploadDoc}
            contract={contract}
            profileId={profile.id}
            onClose={() => setUploadDoc(null)}
            onSaved={refreshAll}
          />
        ) : null}
        {confirmFinalise && selectedBill && selectedModel ? (
          <Modal title={`Finalise ${selectedBill.ra_no}?`} onClose={() => setConfirmFinalise(false)}>
            <div className="space-y-4">
              <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-600">
                <p className="text-sm font-bold text-slate-900">
                  {selectedBill.ra_no} · {contract.name}
                </p>
                <p className="mt-1">
                  Period {prettyPeriod(selectedBill.period_start, selectedBill.period_end)}
                </p>
                <p className="mt-2 flex justify-between">
                  <span>This bill value</span>
                  <b>{inr(selectedModel.totals.taxable)}</b>
                </p>
                <p className="flex justify-between">
                  <span>Net payable</span>
                  <b>{inr(selectedModel.totals.net)}</b>
                </p>
              </div>
              <p className="rounded-xl bg-amber-50 p-2.5 text-[11px] text-amber-800">
                Once finalised this bill locks and its cumulative carries into the next RA.
                Excel, annexure PDF and documents ZIP are generated and stored.
              </p>
              {error ? <p className="text-xs text-red-600">{error}</p> : null}
              <div className="flex gap-2">
                <Button
                  variant="secondary"
                  onClick={() => setConfirmFinalise(false)}
                  disabled={!!busy}
                  className="flex-1 py-3"
                >
                  Cancel
                </Button>
                <Button onClick={() => void doFinalise()} disabled={!!busy} className="flex-[1.4] py-3">
                  {busy === "finalise" ? "Finalising & building files…" : `Confirm finalise ${selectedBill.ra_no}`}
                </Button>
              </div>
            </div>
          </Modal>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {contractSwitch}
      <button
        type="button"
        onClick={() => {
          setNotice(null);
          setError(null);
          setSahajOpen(true);
        }}
        className="flex w-full items-center justify-between gap-3 rounded-2xl bg-white px-4 py-3.5 text-left shadow-sm ring-1 ring-slate-200/70 transition active:bg-slate-50"
      >
        <span className="min-w-0">
          <span className="block text-sm font-bold text-slate-900">Sahaj tracker</span>
          <span className="mt-0.5 block text-xs text-slate-500">
            BP allotment, meter photos & JMR upload status
          </span>
        </span>
        <span className="shrink-0 rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-700">
          Open →
        </span>
      </button>
      {noticeBanner}
      {error ? <p className="rounded-2xl bg-red-50 px-4 py-3 text-xs font-medium text-red-700 ring-1 ring-red-100">{error}</p> : null}

      {readyBills.map((b) => {
        const model = models.get(b.id);
        const docs = requiredDocsByBill.get(b.id) ?? [];
        const missing = docs.filter((d) => !d.satisfied).length;
        return (
          <Card key={b.id} className="space-y-4 border-l-4 border-orange-400 p-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-wide text-orange-700">
                  Ready to finalise
                </p>
                <p className="mt-0.5 text-lg font-bold text-slate-900">{b.ra_no}</p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {prettyPeriod(b.period_start, b.period_end)} · {contract.name}
                </p>
              </div>
              <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${statusTone(b.status)}`}>
                Ready
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <StatTile label="This bill" value={inr(model?.totals.taxable ?? num(b.taxable))} />
              <StatTile label="Net payable" value={inr(model?.totals.net ?? num(b.net))} />
              <StatTile
                label="Documents"
                value={docs.length === 0 ? "None needed" : `${docs.length - missing}/${docs.length} attached`}
                tone={missing > 0 ? "amber" : "green"}
              />
            </div>
            <Button onClick={() => setViewBillId(b.id)} className="w-full py-3">
              View bill &amp; finalise
            </Button>
          </Card>
        );
      })}

      {openBill && openModel ? (
        <Card className="space-y-4 border-l-4 border-brand-500 p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-brand-700">
                Current draft
              </p>
              <p className="mt-0.5 text-lg font-bold text-slate-900">{openBill.ra_no}</p>
              <p className="mt-0.5 text-xs text-slate-500">
                {prettyPeriod(openBill.period_start, openBill.period_end)} · stays open until you
                submit
              </p>
            </div>
            <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${statusTone("open")}`}>
              Draft · open
            </span>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <StatTile label="This bill value" value={inr(openModel.totals.taxable)} />
            <StatTile label="Net payable" value={inr(openModel.totals.net)} />
            <StatTile
              label="Documents"
              value={
                openDocs.length === 0
                  ? "None yet"
                  : `${openDocs.filter((d) => d.satisfied).length}/${openDocs.length} attached`
              }
              tone={openDocs.some((d) => !d.satisfied) ? "amber" : openDocs.length ? "green" : undefined}
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-2xl bg-slate-50 px-3.5 py-3 ring-1 ring-slate-200/60">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Up to previous
              </p>
              <p className="mt-1 text-sm font-bold tabular-nums text-slate-800">
                {inr(openModel.totals.prevTaxable)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                {openClaims.length} claim{openClaims.length === 1 ? "" : "s"} in this draft
              </p>
            </div>
            <div className="rounded-2xl bg-slate-50 px-3.5 py-3 ring-1 ring-slate-200/60">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                Cumulative work
              </p>
              <p className="mt-1 text-sm font-bold tabular-nums text-slate-800">
                {inr(openModel.totals.cumulativeTaxable)}
              </p>
              <p className="mt-0.5 text-[11px] text-slate-400">Including this draft</p>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-2xl bg-amber-50/70 px-3.5 py-3 ring-1 ring-amber-100">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-amber-700">
                Retention held back
              </p>
              <p className="mt-1 text-sm font-bold tabular-nums text-amber-900">
                {inr(openModel.totals.retentionHeld)}
              </p>
            </div>
            <p className="max-w-[45%] text-right text-[11px] leading-relaxed text-amber-700/80">
              Last % of each SOR · usually paid at contract completion
            </p>
          </div>

          {renderBillSitesCard(openBill, openBillSites, openClaims)}

          <div className="grid grid-cols-2 gap-2.5">
            <Button variant="secondary" onClick={() => setViewBillId(openBill.id)} className="py-3">
              View bill
            </Button>
            <Button
              onClick={() => {
                setQuickAddBillId(openBill.id);
                setQuickAddSiteId(null);
                setQuickAdd(true);
              }}
              disabled={openBillSites.length === 0}
              className="py-3"
            >
              + Add manual work
            </Button>
          </div>
          {openBillSites.length === 0 ? (
            <p className="text-center text-[11px] text-slate-400">
              Add a site above to enable work entry for {openBill.ra_no}.
            </p>
          ) : null}
        </Card>
      ) : (
        <Empty title="No open draft" hint="Billing sync did not find an open bill." />
      )}

      {pendingRegister()}

      <CollapsibleCard
        title="Bill history"
        subtitle={`${contractBills.length} bill${contractBills.length === 1 ? "" : "s"} · RA-01 baseline and submitted RAs`}
      >
        <div className="space-y-2.5">
          {contractBills.map((b) => {
            const model = models.get(b.id);
            const docs = requiredDocsByBill.get(b.id) ?? [];
            const missing = docs.filter((d) => !d.satisfied).length;
            return (
              <div
                key={b.id}
                className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-bold text-slate-900">{b.ra_no}</p>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${statusTone(b.status)}`}
                    >
                      {b.status === "sent"
                        ? "Sent"
                        : b.status === "finalised"
                          ? "Finalised"
                          : b.status === "ready"
                            ? "Ready"
                            : b.status === "open"
                              ? "Draft"
                              : "Revised"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    {prettyPeriod(b.period_start, b.period_end)}
                  </p>
                  <p className="mt-0.5 text-xs tabular-nums text-slate-500">
                    {inr(model?.totals.taxable ?? num(b.taxable))} taxable · net{" "}
                    {inr(model?.totals.net ?? num(b.net))}
                  </p>
                  {b.ra_seq === 1 ? (
                    <p className="mt-0.5 text-[11px] text-slate-400">Printed RA-01 baseline</p>
                  ) : null}
                  {b.ra_seq > 1 && docs.length > 0 ? (
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      {docs.length - missing}/{docs.length} documents attached
                    </p>
                  ) : null}
                </div>
                <Button
                  variant="secondary"
                  onClick={() => setViewBillId(b.id)}
                  className="shrink-0 px-4 py-2 text-xs"
                >
                  View
                </Button>
              </div>
            );
          })}
        </div>
      </CollapsibleCard>

      <p className="px-2 text-center text-[11px] leading-relaxed text-slate-400">
        Billing is owner-only. A draft stays open past its 15-day measurement period until you
        finish and submit it. Supporting documents must be attached before finalising.
      </p>

      {quickAdd && quickAddBill && profile ? (
        <QuickAddModal
          key={`${quickAddBill.id}-${quickAddSiteId ?? "any"}`}
          contract={contract}
          bill={quickAddBill}
          items={items}
          stages={stages}
          rules={rules}
          locations={locations}
          aliases={siteAliases}
          flats={flats}
          records={records}
          openingRows={openingRows}
          entries={entries}
          allowedSiteIds={sitesForBill(quickAddBill.id).map((s) => s.location_id)}
          initialSiteId={quickAddSiteId ?? undefined}
          profileId={profile.id}
          onClose={() => {
            setQuickAdd(false);
            setQuickAddSiteId(null);
            setQuickAddBillId(null);
          }}
          onSaved={refreshAll}
        />
      ) : null}
      {pendingClaim && openBill && profile ? (
        <PendingClaimModal
          claim={pendingClaim}
          contract={contract}
          bill={openBill}
          rules={rules}
          locations={locations}
          profileId={profile.id}
          onClose={() => setPendingClaim(null)}
          onSaved={refreshAll}
        />
      ) : null}
      {uploadDoc && profile ? (
        <DocUploadModal
          doc={uploadDoc}
          contract={contract}
          profileId={profile.id}
          onClose={() => setUploadDoc(null)}
          onSaved={refreshAll}
        />
      ) : null}
      {sitePickerOpen && sitePickerBill ? (
        <Modal
          title={`Add sites to ${sitePickerBill.ra_no}`}
          onClose={() => {
            setSitePickerOpen(false);
            setSitePickerBillId(null);
          }}
        >
          <div className="space-y-4">
            <p className="text-xs leading-relaxed text-slate-500">
              Choose the sites whose work will be claimed in {sitePickerBill.ra_no}. You can add
              more at any time.
            </p>
            <div className="max-h-80 space-y-2 overflow-y-auto">
              {locations.filter((l) => l.active).length === 0 ? (
                <p className="rounded-2xl bg-slate-50 p-4 text-center text-xs text-slate-400">
                  No active sites.
                </p>
              ) : null}
              {locations
                .filter((l) => l.active)
                .map((l) => {
                  const added = sitesForBill(sitePickerBill.id).some(
                    (s) => s.location_id === l.id,
                  );
                  return (
                    <div
                      key={l.id}
                      className="flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-800">{l.name}</p>
                        {l.address ? (
                          <p className="mt-0.5 truncate text-xs text-slate-400">{l.address}</p>
                        ) : null}
                      </div>
                      {added ? (
                        <span className="shrink-0 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700">
                          Added
                        </span>
                      ) : (
                        <Button
                          onClick={() => void handleAddBillSite(sitePickerBill, l.id)}
                          disabled={!!busy}
                          className="shrink-0 px-4 py-2 text-xs"
                        >
                          {busy === "site" ? "Adding…" : "Add"}
                        </Button>
                      )}
                    </div>
                  );
                })}
            </div>
            <Button
              variant="secondary"
              onClick={() => {
                setSitePickerOpen(false);
                setSitePickerBillId(null);
              }}
              className="w-full py-3"
            >
              Done
            </Button>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

function StatTile({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "amber" | "green";
}) {
  const cls =
    tone === "amber"
      ? "bg-amber-50 text-amber-800"
      : tone === "green"
        ? "bg-emerald-50 text-emerald-700"
        : "bg-slate-50 text-slate-800";
  return (
    <div className={`rounded-2xl px-3 py-3 ${cls}`}>
      <p className="text-[10px] font-semibold uppercase tracking-wide opacity-60">{label}</p>
      <p className="mt-1 text-sm font-bold leading-tight tabular-nums">{value}</p>
    </div>
  );
}
