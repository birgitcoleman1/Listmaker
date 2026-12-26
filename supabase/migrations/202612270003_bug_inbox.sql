begin;
alter table public.bug_reports drop constraint if exists bug_reports_status_check;
update public.bug_reports set status=case status when 'Resolved' then 'Fixed' else 'New' end
 where status in ('Open','Investigating','Resolved');
alter table public.bug_reports alter column status set default 'New',
 add constraint bug_reports_status_check check(status in ('New','Fixed','Ignored'));
grant delete on public.bug_reports to authenticated;
drop policy if exists report_delete on public.bug_reports;
create policy report_delete on public.bug_reports for delete to authenticated
using(exists(select from public.organization_members m where m.organization_id=bug_reports.organization_id and m.user_id=auth.uid() and m.role in ('admin','owner')));
notify pgrst,'reload schema';
commit;
