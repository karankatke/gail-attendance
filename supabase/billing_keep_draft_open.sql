-- A draft bill covers its 15-day measurement period, but it stays open until the owner
-- explicitly finishes/submits it. Date rollover must NEVER auto-close a draft or create
-- the next RA on its own.
CREATE OR REPLACE FUNCTION public.billing_roll_contract(p_contract text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  today date := public.billing_ist_today();
  p record;
  seq int;
begin
  if not exists (select 1 from public.billing_contracts where key = p_contract and active) then
    return;
  end if;

  -- An existing open draft is never closed automatically.
  if exists (select 1 from public.billing_bills where contract_key = p_contract and status = 'open') then
    return;
  end if;

  -- No open draft (new contract or all earlier bills finalised): create one for the current 15-day period.
  select * into p from public.billing_period_for(today);
  seq := public.billing_next_seq(p_contract);
  perform public.billing_insert_bill(p_contract, seq, p.period_start, p.period_end, 'open');
end $function$;

-- Commercial regulator is a flat-based count item so site work review can suggest it.
update public.billing_items
set flat_source = 'count'
where contract_key = 'amar_katke_lmc' and code = '24' and flat_source is null;
