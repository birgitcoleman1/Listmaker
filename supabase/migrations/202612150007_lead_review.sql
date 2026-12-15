-- Run once in the Listmaker Supabase SQL Editor. Existing rows default to
-- Imported. Re-running does not reset contacts that have since been reviewed.
begin;
alter table public.contacts add column if not exists lead_status text not null default 'imported'
 check (lead_status in ('imported','cleaned'));

create or replace function public.guard_lead_review() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if tg_op='INSERT' then
  new.lead_status:='imported';
 elsif (to_jsonb(new)-'lead_status'-'updated_at') is distinct from (to_jsonb(old)-'lead_status'-'updated_at') then
  new.lead_status:='imported';
 end if;
 return new;
end $$;
drop trigger if exists lead_review_on_change on public.contacts;
create trigger lead_review_on_change before insert or update on public.contacts
 for each row execute function public.guard_lead_review();

create or replace function public.stop_unreviewed_workflows() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 update public.workflow_enrollments set status='stopped'
 where organization_id=new.organization_id and contact_id=new.id and status='active';
 update public.workflow_jobs j set status='cancelled'
 from public.workflow_enrollments e where e.id=j.enrollment_id and e.organization_id=j.organization_id
 and e.organization_id=new.organization_id and e.contact_id=new.id and j.status in ('pending','processing');
 return new;
end $$;
drop trigger if exists lead_review_stop on public.contacts;
create trigger lead_review_stop after update on public.contacts for each row
 when (old.lead_status='cleaned' and new.lead_status='imported') execute function public.stop_unreviewed_workflows();

create or replace function public.require_clean_lead() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.status='active' then
  perform 1 from public.contacts where organization_id=new.organization_id and id=new.contact_id
   and lead_status='cleaned' for update;
  if not found then raise exception 'Mark the contact as Cleaned before starting a workflow.'; end if;
 end if;
 return new;
end $$;
drop trigger if exists lead_review_enrollment on public.workflow_enrollments;
create trigger lead_review_enrollment before insert or update on public.workflow_enrollments
 for each row execute function public.require_clean_lead();

-- Do not let any pre-review jobs resume when a person is approved later.
update public.workflow_enrollments e set status='stopped' from public.contacts c
 where e.organization_id=c.organization_id and e.contact_id=c.id and c.lead_status='imported' and e.status='active';
update public.workflow_jobs j set status='cancelled' from public.workflow_enrollments e
 join public.contacts c on c.organization_id=e.organization_id and c.id=e.contact_id
 where j.organization_id=e.organization_id and j.enrollment_id=e.id and c.lead_status='imported' and j.status in ('processing','pending');

create or replace function public.claim_email_send(p_job uuid) returns boolean
language sql security definer set search_path='' as $$
 with claimed as (
  update public.workflow_jobs j set send_claimed_at=now()
  from public.workflow_enrollments e join public.contacts c on c.id=e.contact_id and c.organization_id=e.organization_id
  where j.id=p_job and j.status='processing' and j.send_claimed_at is null
   and j.enrollment_id=e.id and j.organization_id=e.organization_id and e.status='active' and c.lead_status='cleaned'
  returning j.id
 ) select exists(select 1 from claimed)
$$;
revoke all on function public.claim_email_send(uuid) from public,anon,authenticated;
grant execute on function public.claim_email_send(uuid) to service_role;
notify pgrst,'reload schema';
commit;
select lead_status,count(*) as contacts from public.contacts group by lead_status;
