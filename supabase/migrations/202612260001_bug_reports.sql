begin;
create table public.bug_reports(
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete cascade,
 created_by uuid not null default auth.uid(),
 created_at timestamptz not null default now(),
 page text not null check(length(page) between 1 and 100),
 viewport text not null check(length(viewport)<=40),
 description text not null check(length(trim(description)) between 1 and 3000),
 screenshot text check(length(screenshot)<=1200000 and screenshot like 'data:image/jpeg;base64,%'),
 has_screenshot boolean generated always as (screenshot is not null) stored,
 status text not null default 'Open' check(status in ('Open','Investigating','Resolved')),
 resolution text not null default '' check(length(resolution)<=1500)
);
create index bug_reports_by_workspace on public.bug_reports(organization_id,created_at desc);
alter table public.bug_reports enable row level security;
revoke all on public.bug_reports from public,anon,authenticated;
grant select on public.bug_reports to authenticated;
grant insert(organization_id,page,viewport,description,screenshot),update(status,resolution) on public.bug_reports to authenticated;
create policy report_submit on public.bug_reports for insert to authenticated
 with check(created_by=auth.uid() and exists(select from public.organization_members m
 where m.organization_id=bug_reports.organization_id and m.user_id=auth.uid()));
create policy report_read on public.bug_reports for select to authenticated
 using(exists(select from public.organization_members m where m.organization_id=bug_reports.organization_id
 and m.user_id=auth.uid() and (bug_reports.created_by=auth.uid() or m.role in ('admin','owner'))));
create policy report_triage on public.bug_reports for update to authenticated
 using(exists(select from public.organization_members m where m.organization_id=bug_reports.organization_id
 and m.user_id=auth.uid() and m.role in ('admin','owner')));
notify pgrst,'reload schema';
commit;
