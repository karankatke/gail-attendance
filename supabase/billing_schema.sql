-- ============================================================
--  Owner billing: contracts, SOR catalog, work entries, claims,
--  15-day bills, documents and opening balances from printed RA-01.
-- ============================================================

create table if not exists public.billing_contracts (
  id uuid primary key default gen_random_uuid(),
  key text not null unique,
  name text not null,
  work_type text not null,
  contractor_name text,
  project_name text,
  pan_no text,
  gstin text,
  ggl_gstin text,
  place_of_supply text,
  place_from text,
  sac_code text,
  client_name text,
  consultant_name text,
  loa_text text,
  contractor_sign_name text,
  aop_invoice_prefix text,
  gst_invoice_prefix text,
  cgst_rate numeric(6,2) not null default 9,
  sgst_rate numeric(6,2) not null default 9,
  igst_rate numeric(6,2) not null default 18,
  income_tax_rate numeric(6,2) not null default 1,
  labour_cess_rate numeric(6,2) not null default 1,
  gst_tds_rate numeric(6,2) not null default 2,
  opening_contract_value numeric(20,6) not null default 0,
  opening_taxable numeric(20,6) not null default 0,
  opening_gst numeric(20,6) not null default 0,
  opening_gross numeric(20,6) not null default 0,
  opening_deductions numeric(20,6) not null default 0,
  opening_net numeric(20,6) not null default 0,
  template_key text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.billing_items (
  id uuid primary key default gen_random_uuid(),
  contract_key text not null references public.billing_contracts(key) on delete cascade,
  code text not null,
  title text not null,
  description text,
  group_label text,
  uom text,
  base_rate numeric(16,6),
  flat_source text,
  sort_order int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (contract_key, code)
);

create table if not exists public.billing_stages (
  id uuid primary key default gen_random_uuid(),
  contract_key text not null references public.billing_contracts(key) on delete cascade,
  item_id uuid not null references public.billing_items(id) on delete cascade,
  code text not null,
  stage_no text,
  percent numeric(8,4) not null,
  percent_label text not null,
  description text,
  uom text,
  base_rate numeric(16,6),
  payable_rate numeric(16,6) not null,
  aop_row int,
  sort_order int not null default 0,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (contract_key, code)
);

create index if not exists billing_stages_item_idx on public.billing_stages(item_id);

create table if not exists public.billing_opening_stages (
  id uuid primary key default gen_random_uuid(),
  contract_key text not null,
  item_id uuid not null references public.billing_items(id) on delete cascade,
  stage_id uuid not null unique references public.billing_stages(id) on delete cascade,
  measured_qty numeric(16,4) not null default 0,
  claimed_qty numeric(16,4) not null default 0,
  claimed_amount numeric(20,6) not null default 0,
  created_at timestamptz not null default now()
);

-- Per-flat / per-site measurement rows from the printed RA-01 sheets.
create table if not exists public.billing_opening_rows (
  id uuid primary key default gen_random_uuid(),
  contract_key text not null,
  item_code text,
  stage_code text,
  site_alias text,
  house_no text,
  bp_no text,
  meter_no text,
  qty numeric(16,4),
  work_date date,
  inspection_report_no text,
  row_data jsonb,
  created_at timestamptz not null default now()
);
create index if not exists billing_opening_rows_lookup_idx
  on public.billing_opening_rows(contract_key, item_code, site_alias);

create table if not exists public.billing_site_aliases (
  id uuid primary key default gen_random_uuid(),
  contract_key text not null references public.billing_contracts(key) on delete cascade,
  location_id uuid not null references public.locations(id) on delete cascade,
  alias text not null,
  unique (contract_key, location_id)
);

create table if not exists public.billing_bills (
  id uuid primary key default gen_random_uuid(),
  contract_key text not null references public.billing_contracts(key) on delete cascade,
  ra_seq int not null,
  ra_no text not null,
  period_start date not null,
  period_end date not null,
  status text not null default 'open' check (status in ('open','ready','finalised','sent','revised')),
  submission_date date,
  invoice_no text,
  gst_invoice_no text,
  taxable numeric(20,6) not null default 0,
  gst numeric(20,6) not null default 0,
  gross numeric(20,6) not null default 0,
  deductions numeric(20,6) not null default 0,
  net numeric(20,6) not null default 0,
  previous_taxable numeric(20,6) not null default 0,
  cumulative_taxable numeric(20,6) not null default 0,
  amount_in_words text,
  snapshot jsonb,
  excel_path text,
  excel_generated_at timestamptz,
  finalised_at timestamptz,
  finalised_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (contract_key, ra_no),
  unique (contract_key, ra_seq)
);
create unique index if not exists billing_one_open_bill_idx
  on public.billing_bills(contract_key) where status = 'open';

create table if not exists public.billing_work_entries (
  id uuid primary key default gen_random_uuid(),
  contract_key text not null references public.billing_contracts(key) on delete cascade,
  bill_id uuid not null references public.billing_bills(id) on delete cascade,
  location_id uuid references public.locations(id) on delete set null,
  item_id uuid not null references public.billing_items(id),
  work_date date not null default current_date,
  qty numeric(16,4) not null check (qty > 0),
  uom text,
  inspection_report_no text,
  remarks text,
  source text not null default 'manual',
  details jsonb,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists billing_entries_bill_idx on public.billing_work_entries(bill_id);
create index if not exists billing_entries_location_idx on public.billing_work_entries(location_id);

create table if not exists public.billing_claim_lines (
  id uuid primary key default gen_random_uuid(),
  contract_key text not null references public.billing_contracts(key) on delete cascade,
  bill_id uuid not null references public.billing_bills(id) on delete cascade,
  entry_id uuid not null references public.billing_work_entries(id) on delete cascade,
  item_id uuid not null references public.billing_items(id),
  stage_id uuid not null references public.billing_stages(id),
  location_id uuid references public.locations(id) on delete set null,
  work_date date,
  qty numeric(16,4) not null check (qty > 0),
  rate numeric(16,6) not null,
  amount numeric(20,6) not null,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists billing_claim_lines_bill_idx on public.billing_claim_lines(bill_id);
create index if not exists billing_claim_lines_entry_idx on public.billing_claim_lines(entry_id, stage_id);

create table if not exists public.billing_document_rules (
  id uuid primary key default gen_random_uuid(),
  contract_key text not null references public.billing_contracts(key) on delete cascade,
  item_id uuid not null references public.billing_items(id) on delete cascade,
  doc_type text not null,
  scope text not null default 'entry' check (scope in ('flat','entry')),
  required boolean not null default true,
  label text not null,
  sort_order int not null default 0,
  unique (item_id, doc_type)
);

create table if not exists public.billing_documents (
  id uuid primary key default gen_random_uuid(),
  contract_key text not null references public.billing_contracts(key) on delete cascade,
  doc_type text not null,
  location_id uuid references public.locations(id) on delete set null,
  item_id uuid references public.billing_items(id) on delete set null,
  work_entry_id uuid references public.billing_work_entries(id) on delete set null,
  flat_id uuid references public.site_flats(id) on delete set null,
  file_path text not null,
  file_name text,
  mime_type text,
  size_bytes bigint,
  signed_date date,
  notes text,
  uploaded_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists billing_documents_lookup_idx
  on public.billing_documents(contract_key, doc_type, location_id);

create table if not exists public.billing_audit (
  id uuid primary key default gen_random_uuid(),
  contract_key text,
  bill_id uuid,
  actor uuid,
  action text not null,
  details jsonb,
  created_at timestamptz not null default now()
);

-- ------------------------------------------------------------
--  updated_at
-- ------------------------------------------------------------
drop trigger if exists billing_bills_updated_at on public.billing_bills;
create trigger billing_bills_updated_at
  before update on public.billing_bills
  for each row execute function public.set_updated_at();

-- ------------------------------------------------------------
--  Period helpers (IST)
-- ------------------------------------------------------------
create or replace function public.billing_ist_today()
returns date language sql stable
as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

create or replace function public.billing_period_for(p_date date)
returns table(period_start date, period_end date)
language sql immutable
as $$
  select case when extract(day from p_date) <= 15
              then date_trunc('month', p_date)::date
              else (date_trunc('month', p_date) + interval '15 days')::date end,
         case when extract(day from p_date) <= 15
              then (date_trunc('month', p_date) + interval '14 days')::date
              else (date_trunc('month', p_date) + interval '1 month - 1 day')::date end
$$;

create or replace function public.billing_next_seq(p_contract text)
returns int language sql stable
as $$ select coalesce(max(ra_seq), 0) + 1 from public.billing_bills where contract_key = p_contract $$;

create or replace function public.billing_insert_bill(
  p_contract text, p_seq int, p_start date, p_end date, p_status text
) returns public.billing_bills
language plpgsql security definer set search_path = public
as $$
declare b public.billing_bills;
begin
  insert into public.billing_bills(contract_key, ra_seq, ra_no, period_start, period_end, status)
  values (p_contract, p_seq, 'RA-' || lpad(p_seq::text, 2, '0'), p_start, p_end, p_status)
  returning * into b;
  return b;
end $$;

-- Roll one contract: close any open bill whose period has ended and
-- make sure an open draft always exists.
create or replace function public.billing_roll_contract(p_contract text)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  b public.billing_bills;
  today date := public.billing_ist_today();
  p record;
  seq int;
  guard int := 0;
begin
  if not exists (select 1 from public.billing_contracts where key = p_contract and active) then
    return;
  end if;
  loop
    guard := guard + 1;
    exit when guard > 24;
    select * into b from public.billing_bills
      where contract_key = p_contract and status = 'open'
      order by ra_seq desc limit 1;
    if not found then
      select * into p from public.billing_period_for(today);
      seq := public.billing_next_seq(p_contract);
      perform public.billing_insert_bill(p_contract, seq, p.period_start, p.period_end, 'open');
      exit;
    end if;
    if b.period_end < today then
      update public.billing_bills set status = 'ready' where id = b.id;
      select * into p from public.billing_period_for(b.period_end + 1);
      seq := public.billing_next_seq(p_contract);
      perform public.billing_insert_bill(p_contract, seq, p.period_start, p.period_end, 'open');
      -- loop again in case we are several periods behind
    else
      exit;
    end if;
  end loop;
end $$;

create or replace function public.billing_roll_all()
returns void language plpgsql security definer set search_path = public
as $$
declare c text;
begin
  for c in select key from public.billing_contracts where active loop
    perform public.billing_roll_contract(c);
  end loop;
end $$;

-- Owner-callable sync (also safe to call on every Billing page open)
create or replace function public.billing_sync()
returns void language plpgsql security definer set search_path = public
as $$
begin
  if not public.is_owner() then
    raise exception 'Not allowed';
  end if;
  perform public.billing_roll_all();
end $$;

revoke all on function public.billing_roll_all() from public, anon, authenticated;
revoke all on function public.billing_roll_contract(text) from public, anon, authenticated;
revoke all on function public.billing_insert_bill(text, int, date, date, text) from public, anon, authenticated;
grant execute on function public.billing_sync() to authenticated;

-- ------------------------------------------------------------
--  Claim guard: only open bills, stage belongs to item, qty within measured
-- ------------------------------------------------------------
create or replace function public.billing_claim_lines_guard()
returns trigger language plpgsql security definer set search_path = public
as $$
declare
  b_status text;
  e_item uuid;
  e_qty numeric;
  e_contract text;
  s_item uuid;
  s_contract text;
  s_rate numeric;
  used numeric;
begin
  select status, contract_key into b_status, e_contract from public.billing_bills where id = new.bill_id;
  if b_status is null then raise exception 'Bill not found'; end if;
  if b_status <> 'open' then raise exception 'Bill is not open for new claims'; end if;

  select item_id, qty, contract_key into e_item, e_qty, e_contract from public.billing_work_entries where id = new.entry_id;
  if e_item is null then raise exception 'Work entry not found'; end if;
  select item_id, contract_key, payable_rate into s_item, s_contract, s_rate from public.billing_stages where id = new.stage_id;
  if s_item is null then raise exception 'Stage not found'; end if;
  if e_item <> s_item or new.item_id <> s_item then raise exception 'Stage does not belong to this item'; end if;
  if s_contract <> e_contract then raise exception 'Contract mismatch'; end if;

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
end $$;

drop trigger if exists billing_claim_lines_guard_trg on public.billing_claim_lines;
create trigger billing_claim_lines_guard_trg
  before insert or update on public.billing_claim_lines
  for each row execute function public.billing_claim_lines_guard();

-- ------------------------------------------------------------
--  RLS: billing is owner-only
-- ------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'billing_contracts','billing_items','billing_stages','billing_opening_stages',
    'billing_opening_rows','billing_site_aliases','billing_bills','billing_work_entries',
    'billing_claim_lines','billing_document_rules','billing_documents','billing_audit'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists billing_owner_all on public.%I', t);
    execute format(
      'create policy billing_owner_all on public.%I for all to authenticated using (public.is_owner()) with check (public.is_owner())', t
    );
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

-- ------------------------------------------------------------
--  Storage buckets for billing documents & exports
-- ------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('billing-docs', 'billing-docs', false), ('billing-exports', 'billing-exports', false)
on conflict (id) do nothing;

drop policy if exists "billing_storage_owner_all" on storage.objects;
create policy "billing_storage_owner_all" on storage.objects
  for all to authenticated
  using (bucket_id in ('billing-docs','billing-exports') and public.is_owner())
  with check (bucket_id in ('billing-docs','billing-exports') and public.is_owner());

-- ------------------------------------------------------------
--  Realtime for mutable billing tables
-- ------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['billing_bills','billing_work_entries','billing_claim_lines','billing_documents'] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', t);
    exception when others then
      null;
    end;
  end loop;
end $$;
