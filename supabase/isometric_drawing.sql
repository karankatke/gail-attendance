-- Isometric pipe drawing for the GAIL job card.
-- GI is stored as ordered turns with a length each; MLC is stored as the
-- bend route plus one end-to-end length. Totals are also copied into the
-- existing gi_pipe_length_m / mlc_pipe_length_m columns when the drawing is saved.

alter table public.meter_records
  add column if not exists isometric jsonb;

comment on column public.meter_records.isometric is
  'Pipe route drawing: ordered GI segments and the MLC bend route/total.';
