-- Two flat scopes and two explicit work checkpoints.
-- Applied to the live project as migration `flat_work_scope_and_checkpoints`.
--
-- full_lmc       = our team does GI/MLC piping, meter fixing and conversion.
-- conversion_only= meter and piping already exist (another contractor);
--                  our team only does the conversion.
--
-- meter_piping_done_at is the "meter + piping physically finished" sign-off.
-- conversion_done_at is the "conversion physically finished" sign-off and is
-- only set when meter photo, stove photo and the signed GAIL form all exist.

alter table public.site_flats
  add column if not exists work_scope text not null default 'full_lmc'
  check (work_scope in ('full_lmc','conversion_only'));

alter table public.meter_records
  add column if not exists meter_piping_done_at timestamptz,
  add column if not exists conversion_done_at timestamptz;

-- Backfill only where the evidence already proves the stage was recorded.
update public.meter_records
set meter_piping_done_at = coalesce(meter_piping_done_at, updated_at)
where meter_piping_done_at is null
  and coalesce(btrim(meter_reading), '') <> ''
  and initial_meter_reading is not null
  and coalesce(btrim(meter_make), '') <> ''
  and meter_side is not null
  and gi_pipe_length_m is not null and gi_pipe_length_m > 0
  and mlc_pipe_length_m is not null and mlc_pipe_length_m > 0
  and meter_photo_path is not null;

update public.meter_records
set conversion_done_at = coalesce(conversion_done_at, updated_at)
where conversion_done_at is null
  and meter_photo_path is not null
  and valve_photo_path is not null
  and form_photo_path is not null;

-- Supervisors must be able to tag a flat on site even when it was imported
-- from a sheet (the normal flat-edit policy only covers manual flats).
create or replace function public.set_flat_work_scope(p_flat_id uuid, p_scope text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (public.is_owner() or public.auth_role() = 'supervisor') then
    raise exception 'Not allowed';
  end if;
  if p_scope not in ('full_lmc','conversion_only') then
    raise exception 'Invalid work scope';
  end if;
  update public.site_flats
     set work_scope = p_scope
   where id = p_flat_id;
end;
$$;

revoke all on function public.set_flat_work_scope(uuid, text) from public, anon;
grant execute on function public.set_flat_work_scope(uuid, text) to authenticated;
