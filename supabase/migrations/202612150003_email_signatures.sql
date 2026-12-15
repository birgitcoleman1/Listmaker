-- Run in the Listmaker Supabase SQL Editor. Safe to run again.
begin;
alter table public.email_templates add column if not exists show_signature boolean not null default false;
create table if not exists public.email_signatures (
 organization_id uuid primary key references public.organizations(id) on delete cascade,
 body text not null default '',
 rich_body jsonb not null default '[]'::jsonb
);
alter table public.email_signatures enable row level security;
revoke all on public.email_signatures from public,anon,authenticated;
grant select,insert,update on public.email_signatures to authenticated;
grant select on public.email_signatures to service_role;
do $policies$
begin
 if not exists (select 1 from pg_policies where schemaname='public' and tablename='email_signatures' and policyname='signature_read') then
  create policy signature_read on public.email_signatures for select to authenticated using(public.is_org_member(organization_id));
  create policy signature_create on public.email_signatures for insert to authenticated with check(public.is_org_writer(organization_id));
  create policy signature_edit on public.email_signatures for update to authenticated using(public.is_org_writer(organization_id)) with check(public.is_org_writer(organization_id));
 end if;
end
$policies$;
notify pgrst,'reload schema';
commit;
