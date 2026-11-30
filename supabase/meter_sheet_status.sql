alter table public.meter_records
  add column if not exists reported_total_piping_m numeric,
  add column if not exists sheet_status jsonb,
  add column if not exists sheet_source text;
