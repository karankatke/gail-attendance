-- Billing feedback round 2 (applied live as migration `billing_feedback_v2`):
--   * short_title on items
--   * is_retention on the last stage of every SOR
--   * auto-sync exclusions (removed auto-added batches are not re-added in that bill)
--   * domestic regulators are a per-flat kit item
--   * SOR 14 (GI commissioning) removed from active catalog + baseline
-- Short titles are populated from scripts/billing_short_titles.json.

alter table public.billing_items add column if not exists short_title text;
alter table public.billing_stages add column if not exists is_retention boolean not null default false;

create table if not exists public.billing_auto_exclusions (
  id uuid primary key default gen_random_uuid(),
  contract_key text not null references public.billing_contracts(key) on delete cascade,
  bill_id uuid not null references public.billing_bills(id) on delete cascade,
  item_id uuid not null references public.billing_items(id) on delete cascade,
  flat_id uuid not null references public.site_flats(id) on delete cascade,
  created_by uuid,
  created_at timestamptz not null default now()
);
create unique index if not exists billing_auto_exclusions_uidx
  on public.billing_auto_exclusions(bill_id, item_id, flat_id);

alter table public.billing_auto_exclusions enable row level security;
drop policy if exists billing_owner_all on public.billing_auto_exclusions;
create policy billing_owner_all on public.billing_auto_exclusions
  for all to authenticated using (public.is_owner()) with check (public.is_owner());
grant select, insert, update, delete on public.billing_auto_exclusions to authenticated;
revoke all on public.billing_auto_exclusions from anon;

update public.billing_stages s
set is_retention = true
from (
  select contract_key, item_id, max(sort_order) as mx
  from public.billing_stages
  group by contract_key, item_id
) x
where s.contract_key = x.contract_key and s.item_id = x.item_id and s.sort_order = x.mx;

update public.billing_items
set flat_source = 'count'
where contract_key = 'amar_katke_lmc' and code = '18.a' and flat_source is null;

update public.billing_items
set active = false
where contract_key = 'amar_katke_lmc' and code = '14';
update public.billing_opening_stages
set measured_qty = 0, claimed_qty = 0, claimed_amount = 0
where item_id in (select id from public.billing_items where contract_key = 'amar_katke_lmc' and code = '14');
delete from public.billing_opening_rows
where contract_key = 'amar_katke_lmc' and item_code = '14';
delete from public.billing_work_entries
where contract_key = 'amar_katke_lmc' and source = 'baseline'
  and item_id in (select id from public.billing_items where contract_key = 'amar_katke_lmc' and code = '14')
  and not exists (select 1 from public.billing_claim_lines c where c.entry_id = billing_work_entries.id);
