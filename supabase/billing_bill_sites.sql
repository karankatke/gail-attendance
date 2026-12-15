-- Billing v3: owner-selected sites per bill, no auto-filled claims, ready bills editable until finalise.

create table if not exists public.billing_bill_sites (
  id uuid primary key default gen_random_uuid(),
  contract_key text not null references public.billing_contracts(key) on delete cascade,
  bill_id uuid not null references public.billing_bills(id) on delete cascade,
  location_id uuid not null references public.locations(id) on delete cascade,
  created_by uuid,
  created_at timestamptz not null default now(),
  unique (bill_id, location_id)
);
create index if not exists billing_bill_sites_bill_idx on public.billing_bill_sites(bill_id);

alter table public.billing_bill_sites enable row level security;
drop policy if exists billing_owner_all on public.billing_bill_sites;
create policy billing_owner_all on public.billing_bill_sites
  for all to authenticated using (public.is_owner()) with check (public.is_owner());
grant select, insert, update, delete on public.billing_bill_sites to authenticated;
revoke all on public.billing_bill_sites from anon;

-- The old auto-sync exclusions table is no longer used. Auto-added entries were removed from drafts.
drop table if exists public.billing_auto_exclusions;

-- A bill stays editable once its period closes (status = ready) until it is finalised.
CREATE OR REPLACE FUNCTION public.billing_claim_lines_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  b_status text;
  b_contract text;
  e_item uuid;
  e_qty numeric;
  e_contract text;
  s_item uuid;
  s_contract text;
  s_rate numeric;
  used numeric;
begin
  select status, contract_key into b_status, b_contract from public.billing_bills where id = new.bill_id;
  if b_status is null then raise exception 'Bill not found'; end if;
  if b_status not in ('open', 'ready') then raise exception 'Bill is locked for new claims'; end if;

  select item_id, qty, contract_key into e_item, e_qty, e_contract from public.billing_work_entries where id = new.entry_id;
  if e_item is null then raise exception 'Work entry not found'; end if;
  select item_id, contract_key, payable_rate into s_item, s_contract, s_rate from public.billing_stages where id = new.stage_id;
  if s_item is null then raise exception 'Stage not found'; end if;
  if e_item <> s_item or new.item_id <> s_item then raise exception 'Stage does not belong to this item'; end if;
  if s_contract <> e_contract or b_contract <> e_contract then raise exception 'Contract mismatch'; end if;

  new.rate := s_rate;
  new.amount := round(new.qty * s_rate, 6);

  select coalesce(sum(qty), 0) into used
  from public.billing_claim_lines
  where entry_id = new.entry_id and stage_id = new.stage_id
    and (tg_op = 'INSERT' or id <> new.id);
  if used + new.qty > e_qty + 0.0001 then
    raise exception 'Claim exceeds measured quantity for this stage';
  end if;
  return new;
end $function$;
