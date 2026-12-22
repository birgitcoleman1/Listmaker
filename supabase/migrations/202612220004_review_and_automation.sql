begin;
alter table public.relationships add column brand text check (length(brand)<=200);
grant update(brand) on public.relationships to authenticated;

-- Direct assignments are already copied by lm_entry. Include inherited responsibilities.
create function public.lm_inherited_partners() returns trigger language plpgsql set search_path='' as $$
begin
 insert into public.partner_links(organization_id,partner_id,deal_id,responsibility)
 select p.organization_id,p.partner_id,new.deal_id,string_agg(distinct p.responsibility,' / ')
 from public.partner_links p join public.contacts c on c.organization_id=p.organization_id and c.id=new.contact_id
 where p.organization_id=new.organization_id and p.ended_at is null
 and (p.company_id=c.company_id or lower(btrim(p.brand))=lower(nullif(btrim(new.brand),'')))
 group by p.organization_id,p.partner_id on conflict do nothing;
 return new;
end $$;
create trigger lm_inherited_partners after update of deal_id on public.relationships
 for each row when (new.deal_id is not null and old.deal_id is null) execute function public.lm_inherited_partners();

-- Keep the original importer and its exact matching and replay behavior.
create function public.import_reviewed_workbook(p_org uuid,p_rows jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare r jsonb; result jsonb; person uuid; decision jsonb; fresh jsonb; k text;
begin
 if not public.is_org_writer(p_org) then raise exception 'Workspace write access required'; end if;
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)>1000 then raise exception 'Invalid batch'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
 select jsonb_agg(x) into fresh from jsonb_array_elements(p_rows) x
 where x->'classification'->'approved'='true'::jsonb and x->>'type'='Contact'
 and not exists(select from public.cleaner_records cr where cr.organization_id=p_org and
 cr.fingerprint=md5(jsonb_build_array(x->>'file',x->>'id',x->'original')::text));
 result:=public.import_listcleaner(p_org,p_rows);
 for r in select value from jsonb_array_elements(fresh) loop
  select contact_id into strict person from public.cleaner_records where organization_id=p_org and
    fingerprint=md5(jsonb_build_array(r->>'file',r->>'id',r->'original')::text);
  decision:=r->'classification';
  k:=decision->>'kind';
  insert into public.relationships(organization_id,contact_id,kind,stage,paused,long_months,warm_months)
  values(p_org,person,k,case when k='lead' then decision->>'stage' end,k='lead',
    case when k='lead' then nullif(decision->>'long','')::int end,
    case when k='lead' then nullif(decision->>'warm','')::int end)
  on conflict(organization_id,contact_id,kind) do nothing;
  if nullif(decision->>'partner','') is not null then
   insert into public.partner_links(organization_id,contact_id,partner_id,responsibility)
   values(p_org,person,(decision->>'partner')::uuid,'Relationship follow-up') on conflict do nothing;
  end if;
 end loop;
 return result;
end $$;
revoke all on function public.import_reviewed_workbook(uuid,jsonb) from public,anon;
grant execute on function public.import_reviewed_workbook(uuid,jsonb) to authenticated;

alter table public.lifecycle_rules add enabled_since timestamptz,
 add decision text check(length(decision)<=120),add task_title text check(length(task_title)<=500);
-- A named decision can take only one branch per stage entry.
create table public.lifecycle_decisions(
 cycle uuid not null, decision text not null, outcome text not null,
 primary key(cycle,decision)
);
alter table public.lifecycle_decisions enable row level security;
revoke all on public.lifecycle_decisions from public,anon,authenticated;

alter table public.workflow_enrollments add lifecycle_rule_id uuid references public.lifecycle_rules;
alter table public.tasks add lifecycle_cycle uuid;
create index lm_cycle_tasks on public.tasks(organization_id,lifecycle_cycle) where lifecycle_cycle is not null;
create unique index lm_one_workflow_cycle on public.workflow_enrollments(organization_id,lead_cycle,workflow_id) where lead_cycle is not null and lifecycle_rule_id is not null;
create function public.lm_rule_switch() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='UPDATE' and old.enabled is not distinct from new.enabled then return new; end if;
 new.enabled_since=case when new.enabled then now() end;
 if tg_op='UPDATE' and not coalesce(new.enabled,false) then
  update public.workflow_jobs j set status='cancelled' from public.workflow_enrollments e
   where j.enrollment_id=e.id and j.organization_id=new.organization_id and e.organization_id=new.organization_id
   and e.lifecycle_rule_id=new.id and j.status='pending';
  update public.workflow_enrollments set status='stopped' where organization_id=new.organization_id and lifecycle_rule_id=new.id and status='active';
 end if;
 return new;
end $$;
create trigger lm_rule_switch before insert or update of enabled on public.lifecycle_rules for each row execute function public.lm_rule_switch();
create or replace function public.lifecycle_tick() returns int language plpgsql security definer set search_path=public,pg_temp as $$
declare l record; r record; en uuid; s record; elapsed int; n int:=0; replied boolean;
begin
 for l in select a.*,v.next_at from relationships a join lead_schedule v on v.id=a.id and v.organization_id=a.organization_id join contacts c on c.organization_id=a.organization_id and c.id=a.contact_id
 where not a.paused and a.deal_id is null and a.stage<>'dormant' and c.quarantined_at is null
 and coalesce((select kind from activities where organization_id=a.organization_id and contact_id=a.contact_id and kind in ('contact_deleted','contact_restored') order by created_at desc,id desc limit 1),'')<>'contact_deleted'
 and (v.next_at<=now() or exists(select from lifecycle_rules x where x.organization_id=a.organization_id and x.stage=a.stage and x.enabled and coalesce(x.enabled_since,x.created_at)<=a.stage_entered_at and a.stage_entered_at+a.held+make_interval(days=>x.delay_days)<=now() and not exists(select from lifecycle_runs where cycle=a.cycle and rule_id=x.id)))
 order by a.checked_at nulls first limit 100 for update of a skip locked loop
 update relationships set checked_at=now() where id=l.id;
 n=n+1;
 select exists(select from email_messages where organization_id=l.organization_id and contact_id=l.contact_id and direction='inbound' and message_at>=l.stage_entered_at) into replied;
 for r in select * from lifecycle_rules where organization_id=l.organization_id and stage=l.stage and enabled and coalesce(enabled_since,created_at)<=l.stage_entered_at and l.stage_entered_at+l.held+make_interval(days=>delay_days)<=now() and not exists(select from lifecycle_runs where cycle=l.cycle and rule_id=lifecycle_rules.id) order by delay_days,created_at,id loop
 if nullif(btrim(r.decision),'') is not null and exists(select from lifecycle_decisions
  where cycle=l.cycle and decision=lower(btrim(r.decision)) and outcome<>r.condition) then
  insert into lifecycle_runs values(l.cycle,r.id);
  continue;
 end if;
 if r.condition='reply' and not replied or r.condition='no reply' and replied then continue; end if;
 if r.condition in ('task done','task open') and not exists(select from tasks where organization_id=l.organization_id and contact_id=l.contact_id and (nullif(btrim(r.task_title),'') is null or lower(btrim(title))=lower(btrim(r.task_title))) and (lifecycle_cycle=l.cycle or lead_cycle=l.cycle or (lifecycle_cycle is null and lead_cycle is null and created_at>=l.stage_entered_at)) and (status='done')=(r.condition='task done')) then continue; end if;
 if r.action=l.stage then
 insert into lifecycle_runs values(l.cycle,r.id);
 continue;
 end if;
 if r.action in ('long_term','warm','hot','dormant') and exists(select from lead_stage_history where relationship_id=l.id and new_stage=r.action and created_at>now()-interval '1 day' and old_stage is not null and (select count(*) from lead_stage_history where relationship_id=l.id and created_at>now()-interval '1 day')>=5) then
 -- Break automated loops without blocking manual corrections.
 update relationships set paused=true where id=l.id;
 exit;
 end if;
 if r.action in ('task','reminder') then
 insert into tasks(organization_id,contact_id,title,due_at,lifecycle_cycle) values(l.organization_id,l.contact_id,r.label,now(),l.cycle);
 elsif r.action='assign' then
 insert into partner_links(organization_id,partner_id,contact_id,responsibility) values(l.organization_id,r.partner_id,l.contact_id,r.label) on conflict do nothing;
 elsif r.action='email workflow' then
 perform pg_advisory_xact_lock(hashtextextended(l.organization_id::text||l.contact_id::text,0));
 if exists(select from workflow_enrollments where organization_id=l.organization_id and lead_cycle=l.cycle and workflow_id=r.workflow_id) then
 insert into lifecycle_runs values(l.cycle,r.id);
 continue;
 end if;
 if exists(select from workflow_enrollments where organization_id=l.organization_id and contact_id=l.contact_id and status='active')
 or not exists(select from contacts where id=l.contact_id and organization_id=l.organization_id and lead_status='cleaned')
 or not exists(select from workflows where id=r.workflow_id and enabled and organization_id=l.organization_id)
 or not exists(select from workflow_steps where workflow_id=r.workflow_id and organization_id=l.organization_id and kind='email' and template_id is not null) then continue; end if;
 insert into workflow_enrollments(organization_id,workflow_id,contact_id,status,lead_cycle,lifecycle_rule_id) values(l.organization_id,r.workflow_id,l.contact_id,'active',l.cycle,r.id) returning id into en;
 elapsed=0;
 for s in select * from workflow_steps where workflow_id=r.workflow_id and organization_id=l.organization_id order by step_order loop
 elapsed=elapsed+s.delay_days;
 insert into workflow_jobs(organization_id,enrollment_id,step_id,run_at,idempotency_key) values(l.organization_id,en,s.id,now()+make_interval(days=>elapsed),en::text||':'||s.id::text);
 end loop;
 elsif r.action='exit' then
 update relationships set paused=true where id=l.id;
 else
 update relationships set stage=r.action where id=l.id;
 end if;
 if nullif(btrim(r.decision),'') is not null then
 insert into lifecycle_decisions values(l.cycle,lower(btrim(r.decision)),r.condition) on conflict do nothing;
 end if;
 insert into lifecycle_runs values(l.cycle,r.id);
 exit when r.action in ('exit','long_term','warm','hot','dormant');
 end loop;
 if l.next_at<=now() then
 update relationships set stage=case l.stage when 'warm' then 'hot' else 'warm' end where id=l.id and cycle=l.cycle and not paused and deal_id is null;
 end if;
 end loop;
 return n;
end $$;
revoke all on function public.lifecycle_tick() from public,anon,authenticated;
grant execute on function public.lifecycle_tick() to service_role;
notify pgrst,'reload schema';
commit;
