import { Button, CollapsibleCard } from "../ui";
import { inr, type BillingBill, type BillingContract } from "../../lib/billing";
import type { SiteWorkSuggestion } from "../../lib/billingSiteSuggestions";
import type { MeterRecord, SiteFlat } from "../../lib/types";
import { SiteWorkReview } from "./SiteWorkReview";

export function BillingSiteCard({
  bill,
  contract,
  siteId,
  siteName,
  index,
  claimCount,
  claimAmount,
  suggestions,
  flats,
  records,
  profileId,
  onAddManual,
  onRemove,
  onSaved,
}: {
  bill: BillingBill;
  contract: BillingContract;
  siteId: string;
  siteName: string;
  index: number;
  claimCount: number;
  claimAmount: number;
  suggestions: SiteWorkSuggestion[];
  flats: SiteFlat[];
  records: MeterRecord[];
  profileId: string;
  onAddManual: () => void;
  onRemove: () => void;
  onSaved: () => Promise<void> | void;
}) {
  return (
    <CollapsibleCard
      defaultOpen={true}
      leading={
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-sm font-bold text-brand-700">
          {index + 1}
        </span>
      }
      title={siteName}
      subtitle={
        claimCount > 0
          ? `${claimCount} claim${claimCount === 1 ? "" : "s"} · ${inr(claimAmount)} this bill`
          : "No claims yet · review work recorded at this site"
      }
      badge={suggestions.length > 0 ? `${suggestions.length} work item${suggestions.length === 1 ? "" : "s"}` : undefined}
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2.5">
          <Button variant="secondary" onClick={onAddManual} className="w-full py-2.5 text-xs">
            + Add manual work
          </Button>
          <button
            type="button"
            onClick={onRemove}
            className="w-full rounded-xl border border-red-100 bg-red-50/60 px-4 py-2.5 text-xs font-semibold text-red-600 transition active:bg-red-100"
          >
            Remove site
          </button>
        </div>

        <SiteWorkReview
          contract={contract}
          bill={bill}
          siteId={siteId}
          siteName={siteName}
          suggestions={suggestions}
          flats={flats}
          records={records}
          profileId={profileId}
          onSaved={onSaved}
        />
      </div>
    </CollapsibleCard>
  );
}
