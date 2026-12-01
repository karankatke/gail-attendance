-- Locking and edit history for finished meter records.
-- locked_at is null while the record can be edited. edit_history is an
-- append-only JSON array of created / locked / unlocked / edited entries.

alter table public.meter_records
  add column if not exists locked_by_profile_id uuid references public.profiles(id) on delete set null,
  add column if not exists locked_at timestamptz,
  add column if not exists edit_history jsonb not null default '[]'::jsonb;

comment on column public.meter_records.locked_by_profile_id is
  'Supervisor who locked the finished record.';
comment on column public.meter_records.locked_at is
  'When the record was locked. Null means it can be edited.';
comment on column public.meter_records.edit_history is
  'Append-only lock/unlock/edit trail with field changes.';
