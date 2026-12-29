begin;
create schema if not exists site_author;
revoke all on schema site_author from public, anon, authenticated;
grant usage on schema site_author to anon, authenticated;

-- Owner privileges are confined to a fixed, read-only projection.
create or replace view site_author.discord_avatar with (security_barrier = true) as
select candidate.url
from auth.identities i
cross join lateral (values
    (1, i.identity_data ->> 'avatar_url'),
    (2, i.identity_data ->> 'picture')
) as candidate(priority, url)
where i.provider = 'discord' and i.provider_id = '710697625917325323'
  and candidate.url ~ '^https://cdn[.]discordapp[.]com/(avatars/710697625917325323/(a_)?[0-9a-f]{32}[.](png|jpg|webp|gif)|embed/avatars/[0-5][.]png)([?]size=[0-9]{2,4})?$'
order by candidate.priority
limit 1;
revoke all on site_author.discord_avatar from public, anon, authenticated;
grant select on site_author.discord_avatar to anon, authenticated;

create or replace function public.get_site_author_avatar()
returns text language sql stable security invoker set search_path = ''
as $$ select url from site_author.discord_avatar $$;
revoke all on function public.get_site_author_avatar() from public;
grant execute on function public.get_site_author_avatar() to anon, authenticated;
commit;
