-- Domestic / commercial / industrial classification.
-- Applied to the live project as migration `site_connection_type`.
--
-- locations.connection_type is the site default.
-- site_flats.connection_type overrides it for one connection, so a mostly
-- domestic building can still mark a ground-floor shop as commercial.

alter table public.locations
  add column if not exists connection_type text not null default 'domestic'
  check (connection_type in ('domestic','commercial','industrial'));

alter table public.site_flats
  add column if not exists connection_type text
  check (connection_type is null or connection_type in ('domestic','commercial','industrial'));
