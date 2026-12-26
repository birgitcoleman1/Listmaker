begin;
-- Task names live once per workspace. Existing tasks remain the assignment/history records.
create table public.shared_tasks (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete cascade,
 name text not null check(length(btrim(name)) between 1 and 120),
 instructions text not null default '',
 code text not null default gen_random_uuid()::text,
 created_at timestamptz not null default now(),
 unique(organization_id,id), unique(organization_id,code)
);
create unique index shared_task_names on public.shared_tasks(organization_id,lower(btrim(name)));
alter table public.shared_tasks enable row level security;
revoke all on public.shared_tasks from public,anon,authenticated;
grant select,insert(organization_id,name,instructions),update(name,instructions) on public.shared_tasks to authenticated;
create policy shared_task_read on public.shared_tasks for select to authenticated using(public.is_org_member(organization_id));
create policy shared_task_add on public.shared_tasks for insert to authenticated with check(public.is_org_writer(organization_id));
create policy shared_task_edit on public.shared_tasks for update to authenticated using(public.is_org_writer(organization_id)) with check(public.is_org_writer(organization_id));
create function public.seed_shared_tasks(o uuid) returns void language sql security definer set search_path='' as $$
insert into public.shared_tasks(organization_id,code,name,instructions) values
(o,'follow','Follow up','Review the last interaction and decide how to reconnect.'),
(o,'six','Six-month check-in','Review the original timing before contacting. Existing due dates are preserved.'),
(o,'waiting','Awaiting response','Check for a reply before taking another step.'),
(o,'review','Review next action','Read the original instructions first. No contact is implied.')
on conflict do nothing
$$;
revoke all on function public.seed_shared_tasks(uuid) from public,anon,authenticated;
create function public.seed_workspace_tasks() returns trigger language plpgsql security definer set search_path='' as $$
begin perform public.seed_shared_tasks(new.id);return new;end $$;
create trigger shared_task_setup after insert on public.organizations for each row execute function public.seed_workspace_tasks();
do $$ declare o uuid;begin for o in select id from public.organizations loop perform public.seed_shared_tasks(o);end loop;end $$;

alter table public.tasks add column shared_task_id uuid,
 add constraint shared_task_workspace foreign key(organization_id,shared_task_id) references public.shared_tasks(organization_id,id);
create function public.shared_task_code(t text) returns text language sql immutable set search_path='' as $$
select case
 when t ~* '(no action|do not|don.t contact|unsubscribe|opt.out|not interested|stop contact)' then 'review'
 when t ~* '(^|[^0-9])(6|six)[ -]*(mo|mth)' then 'six'
 when t ~* '(waiting|await|pending reply|pending response|wait for)' then 'waiting'
 when t ~* '(follow[ -]?up|reach out|call back|reconnect|check[ -]?in|send email|schedule call)' then 'follow'
 else 'review' end
$$;
update public.tasks t set shared_task_id=s.id from public.shared_tasks s
 where s.organization_id=t.organization_id and s.code=public.shared_task_code(t.title);
alter table public.tasks alter column shared_task_id set not null;
create index task_assignments on public.tasks(organization_id,shared_task_id,contact_id,status);
-- Imports, lifecycle rules and old clients may still supply an instruction as the title.
create function public.resolve_shared_task() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.shared_task_id is null then
  select id into new.shared_task_id from public.shared_tasks
  where organization_id=new.organization_id and (lower(btrim(name))=lower(btrim(new.title)) or code=public.shared_task_code(new.title))
  order by (lower(btrim(name))=lower(btrim(new.title))) desc limit 1;
 end if;
 return new;
end $$;
create trigger assign_shared_task before insert on public.tasks for each row execute function public.resolve_shared_task();

-- One selection assigns an existing task. Reassigning keeps original text, dates and workflow links.
create function public.assign_contact_task(p_org uuid,p_contact uuid,p_task uuid,p_previous uuid default null)
returns void language plpgsql security definer set search_path='' as $$
declare task_name text;
begin
 if not public.is_org_writer(p_org) then raise exception 'Workspace access required';end if;
 perform 1 from public.contacts where organization_id=p_org and id=p_contact and quarantined_at is null for update;
 if not found or coalesce((select kind from public.activities where organization_id=p_org and contact_id=p_contact and kind in ('contact_deleted','contact_restored') order by created_at desc,id desc limit 1),'')='contact_deleted'
 then raise exception 'Contact unavailable';end if;
 select name into strict task_name from public.shared_tasks where organization_id=p_org and id=p_task;
 if p_task=p_previous then return;end if;
 if p_previous is not null then
  update public.tasks set shared_task_id=p_task where organization_id=p_org and contact_id=p_contact and shared_task_id=p_previous and status is distinct from 'done';
  if not found then raise exception 'Assignment changed. Reopen the contact.';end if;
 elsif not exists(select from public.tasks where organization_id=p_org and contact_id=p_contact and shared_task_id=p_task and status is distinct from 'done') then
  insert into public.tasks(organization_id,contact_id,shared_task_id,title,status) values(p_org,p_contact,p_task,task_name,'open');
 end if;
end $$;
revoke all on function public.assign_contact_task(uuid,uuid,uuid,uuid) from public,anon;
grant execute on function public.assign_contact_task(uuid,uuid,uuid,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
select o.name as workspace,s.name as shared_task,count(distinct t.contact_id) filter(where t.status is distinct from 'done') as active_contacts,
 count(t.id) as preserved_records from public.shared_tasks s join public.organizations o on o.id=s.organization_id left join public.tasks t on t.shared_task_id=s.id
 where public.is_org_member(s.organization_id) or current_user='postgres' group by s.organization_id,o.name,s.name order by o.name,s.name;
