-- Run in Supabase SQL Editor before using the exclusion editor.
-- Existing progress values and RLS policies remain in place.
begin;
alter table public.seer_server_settings
    add column if not exists catalog_exclusions jsonb not null
    default '{"pet":"","skin":"","mintmark":""}'::jsonb
    check (jsonb_typeof(catalog_exclusions) = 'object'
        and jsonb_typeof(catalog_exclusions->'pet') = 'string'
        and jsonb_typeof(catalog_exclusions->'skin') = 'string'
        and jsonb_typeof(catalog_exclusions->'mintmark') = 'string'
        and catalog_exclusions ?& array['pet', 'skin', 'mintmark']);
comment on column public.seer_server_settings.catalog_exclusions is
    'Catalog availability exclusions by kind: newline-separated positive IDs or inclusive ID ranges, with optional # comments.';
notify pgrst, 'reload schema';
commit;
