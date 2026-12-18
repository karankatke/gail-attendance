-- Owner-only Sahaj BP assignment list and per-flat progress tracker.
create table if not exists public.sahaj_assignments (
  bp_number text primary key,
  consumer_name text,
  mobile_masked text,
  address text,
  source_file text,
  as_of_label text,
  imported_at timestamptz not null default now()
);
alter table public.sahaj_assignments enable row level security;
drop policy if exists sahaj_owner_all on public.sahaj_assignments;
create policy sahaj_owner_all on public.sahaj_assignments
  for all to authenticated using (public.is_owner()) with check (public.is_owner());
grant select, insert, update, delete on public.sahaj_assignments to authenticated;
revoke all on public.sahaj_assignments from anon;

create table if not exists public.sahaj_tracker (
  id uuid primary key default gen_random_uuid(),
  contract_key text not null references public.billing_contracts(key) on delete cascade,
  location_id uuid not null references public.locations(id) on delete cascade,
  site_flat_id uuid references public.site_flats(id) on delete set null,
  bp_number text,
  flat_number text,
  consumer_name text,
  meter_number text,
  meter_details_done boolean not null default false,
  meter_photo_uploaded boolean not null default false,
  gi_ready boolean not null default false,
  rfc_mail_sent boolean not null default false,
  rfc_approved boolean not null default false,
  gail_form_uploaded boolean not null default false,
  notes text,
  updated_by uuid,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (contract_key, location_id, flat_number)
);
alter table public.sahaj_tracker enable row level security;
drop policy if exists sahaj_owner_all on public.sahaj_tracker;
create policy sahaj_owner_all on public.sahaj_tracker
  for all to authenticated using (public.is_owner()) with check (public.is_owner());
grant select, insert, update, delete on public.sahaj_tracker to authenticated;
revoke all on public.sahaj_tracker from anon;
