-- Apply in the Listmaker Supabase project. Each workspace owns its backlog.
begin;
create table if not exists public.feature_requests (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete cascade,
 headline text not null check (length(trim(headline)) between 1 and 140),
 description text not null check (length(trim(description)) between 1 and 1000),
 status text not null default 'Noted' check(status in ('Noted','Working on','Deployed')),
 bundle text not null default '' check(length(bundle)<=80),
 created_by uuid not null default auth.uid(),
 created_at timestamptz not null default now()
);
create index if not exists feature_requests_workspace_created on public.feature_requests(organization_id,created_at desc);
alter table public.feature_requests enable row level security;
revoke all on public.feature_requests from public,anon,authenticated;
grant select,delete on public.feature_requests to authenticated;
grant insert(organization_id,headline,description,bundle),update(headline,description,status,bundle) on public.feature_requests to authenticated;
drop policy if exists workspace_admin_requests on public.feature_requests;
create policy workspace_admin_requests on public.feature_requests for all to authenticated
 using(exists(select 1 from public.organization_members m
 where m.organization_id=feature_requests.organization_id and m.user_id=auth.uid() and m.role in ('owner','admin')))
 with check(exists(select 1 from public.organization_members m
 where m.organization_id=feature_requests.organization_id and m.user_id=auth.uid() and m.role in ('owner','admin')));
commit;
