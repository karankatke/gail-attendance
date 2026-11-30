-- Supervisors can add or complete meter details for any flat, not only records
-- they created themselves. The record still keeps created_by_profile_id as the
-- first person who entered it, and updated_by_profile_id as the last editor.
drop policy if exists "meter_records_sup_insert" on public.meter_records;
create policy "meter_records_sup_insert"
  on public.meter_records for insert
  to authenticated
  with check (auth_role() = 'supervisor');

drop policy if exists "meter_records_sup_update" on public.meter_records;
create policy "meter_records_sup_update"
  on public.meter_records for update
  to authenticated
  using (auth_role() = 'supervisor')
  with check (auth_role() = 'supervisor');
