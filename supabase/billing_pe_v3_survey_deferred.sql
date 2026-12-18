-- PE RA-01 v3: survey 1.1 deferred to contract end; GI sleeve 3.2.2 excluded (included in LMC TF guard).
-- Adds contract-end pending metadata to billing_items so the owner-only pending register can show
-- deferred items separately from regular pending/retention stages.

alter table public.billing_items add column if not exists claim_timing text not null default 'normal';
alter table public.billing_items add column if not exists contract_end_qty numeric(16,4);
alter table public.billing_items add column if not exists contract_end_note text;

update public.billing_items
set active = false,
    claim_timing = 'contract_end',
    contract_end_qty = 3,
    contract_end_note = 'All surveys can only be claimed at the end of the contract.'
where contract_key = 'amar_katke_pe' and code = '1.1';

update public.billing_items
set active = false,
    claim_timing = 'excluded',
    contract_end_qty = null,
    contract_end_note = 'Included in PE to LMC as TF guard - not claimable separately.'
where contract_key = 'amar_katke_pe' and code = '3.2.2';

update public.billing_opening_stages o
set measured_qty = 0, claimed_qty = 0, claimed_amount = 0
from public.billing_items i
where o.item_id = i.id
  and i.contract_key = 'amar_katke_pe'
  and i.code in ('1.1', '3.2.2');

delete from public.billing_opening_rows
where contract_key = 'amar_katke_pe' and item_code in ('1.1', '3.2.2');

delete from public.billing_work_entries e
using public.billing_items i
where e.item_id = i.id
  and e.contract_key = 'amar_katke_pe'
  and e.source = 'baseline'
  and i.code in ('1.1', '3.2.2');

update public.billing_contracts
set opening_contract_value = 280061.463,
    opening_taxable = 264370.21235,
    opening_gst = 47586.638223,
    opening_gross = 311956.850573,
    opening_deductions = 11050.67487623,
    opening_net = 300906.17569677
where key = 'amar_katke_pe';

update public.billing_bills
set taxable = 264370.21235,
    gst = 47586.638223,
    gross = 311956.850573,
    deductions = 11050.67487623,
    net = 300906.17569677,
    previous_taxable = 0,
    cumulative_taxable = 264370.21235
where contract_key = 'amar_katke_pe' and ra_seq = 1;
