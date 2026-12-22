begin;
create unique index lm_deal_org on public.deals(organization_id,id);

alter table public.relationships add paused boolean not null default false,
 add paused_at timestamptz, add held interval not null default interval '0',
 add cycle uuid not null default gen_random_uuid(), add deal_id uuid,
 add foreign key(organization_id,deal_id) references public.deals(organization_id,id),
 add check(kind='lead' or deal_id is null);
grant update(paused,deal_id) on public.relationships to authenticated;
create table public.lifecycle_defaults(organization_id uuid primary key references public.organizations,
 long_months int not null check(long_months between 1 and 120),
 warm_months int not null check(warm_months between 1 and 120));
create table public.partners(id uuid primary key default gen_random_uuid(),organization_id uuid references public.organizations not null,
 name text not null, expertise text, geography text,industry text, unique(organization_id,id));
create table public.partner_links(id uuid primary key default gen_random_uuid(),organization_id uuid not null,
 partner_id uuid not null,contact_id uuid,company_id uuid,brand text,deal_id uuid,
 responsibility text not null,created_at timestamptz default now(),ended_at timestamptz,
 check(num_nonnulls(contact_id,company_id,brand,deal_id)=1),
 foreign key(organization_id,partner_id) references public.partners(organization_id,id),
 foreign key(organization_id,contact_id) references public.contacts(organization_id,id),
 foreign key(organization_id,company_id) references public.companies(organization_id,id),
 foreign key(organization_id,deal_id) references public.deals(organization_id,id));
create unique index lm_assignment on public.partner_links(organization_id,partner_id,contact_id,company_id,brand,deal_id) nulls not distinct where ended_at is null;
alter table public.tasks add lead_cycle uuid,add responsible_person text,add next_action text;
create unique index lm_plan on public.tasks(lead_cycle) where lead_cycle is not null;
create table public.lifecycle_rules(id uuid primary key default gen_random_uuid(),organization_id uuid not null references public.organizations,
 stage text not null check(stage in ('long_term','warm','hot')),delay_days int not null check(delay_days between 0 and 3650),
 condition text not null check(condition in ('always','reply','no reply','task done','task open')),
 action text not null check(action in ('task','reminder','assign','email workflow','exit','long_term','warm','hot','dormant')),
 label text not null,partner_id uuid,workflow_id uuid,enabled boolean default false,created_at timestamptz default now(),
 check(action<>'assign' or partner_id is not null),check(action<>'email workflow' or workflow_id is not null),
 foreign key(organization_id,partner_id) references public.partners(organization_id,id),
 foreign key(organization_id,workflow_id) references public.workflows(organization_id,id));
create table public.lifecycle_runs(cycle uuid,rule_id uuid references public.lifecycle_rules,primary key(cycle,rule_id));
alter table public.lifecycle_runs enable row level security;
alter table public.workflow_enrollments add lead_cycle uuid;
do $$
declare t text;
begin
 foreach t in array array['partners','partner_links','lifecycle_defaults','lifecycle_rules'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('create policy members on public.%I for select to authenticated using(exists(select from public.organization_members m where m.organization_id=%I.organization_id and m.user_id=auth.uid()))',t,t);
 execute format('create policy editors on public.%I for all to authenticated using(exists(select from public.organization_members m where m.organization_id=%I.organization_id and m.user_id=auth.uid() and m.role in (%s)))',t,t,case when t like 'lifecycle%' then '''owner'',''admin''' else '''owner'',''admin'',''member''' end);
 execute format('revoke all on public.%I from anon,authenticated',t);
 execute format('grant select,insert on public.%I to authenticated',t);
 end loop;
end $$;
grant update(ended_at) on public.partner_links to authenticated;
grant update(enabled) on public.lifecycle_rules to authenticated;
grant update on public.lifecycle_defaults,public.partners to authenticated;
revoke insert on public.relationships from authenticated;
grant insert(organization_id,contact_id,kind,stage,long_months,warm_months,paused) on public.relationships to authenticated;
create view public.lead_schedule with(security_invoker=true) as
 select r.*,case when not paused and deal_id is null then stage_entered_at+held+make_interval(months=>case stage when 'long_term' then coalesce(r.long_months,d.long_months,6) when 'warm' then coalesce(r.warm_months,d.warm_months,3) end) end next_at
 from public.relationships r left join public.lifecycle_defaults d using(organization_id) where kind='lead';
grant select on public.lead_schedule to authenticated;
create function public.lm_entry() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.kind<>'lead' then return new; end if;
 if tg_op='INSERT' or new.stage<>old.stage then
 new.held=interval '0';
 new.paused_at=case when new.paused then now() end;
 elsif new.paused and not old.paused then new.paused_at=now();
 elsif old.paused and not new.paused then
 new.held=old.held+(now()-old.paused_at);
 new.paused_at=null;
 end if;
 if tg_op='UPDATE' then
 if old.deal_id is not null and (new.deal_id is distinct from old.deal_id or new.stage<>old.stage) then raise exception 'Already converted'; end if;
 if new.deal_id is distinct from old.deal_id then
 if not exists(select from deals d join contacts c on c.organization_id=d.organization_id and c.id=new.contact_id where d.organization_id=new.organization_id and d.id=new.deal_id and d.contact_id=c.id and (c.company_id is null or d.company_id=c.company_id)) then raise exception 'Choose a deal with matching contact and company'; end if;
 insert into partner_links(organization_id,partner_id,deal_id,responsibility)
 select organization_id,partner_id,new.deal_id,responsibility from partner_links where organization_id=new.organization_id and contact_id=new.contact_id and ended_at is null on conflict do nothing;
 end if;
 if new.stage<>old.stage or new.paused or new.deal_id is not null then
 update workflow_jobs set status='cancelled' where enrollment_id in(select id from workflow_enrollments where lead_cycle=old.cycle) and status='pending';
 update workflow_enrollments set status='stopped' where lead_cycle=old.cycle and status='active';
 end if;
 if new.stage=old.stage and not(old.paused and not new.paused) then return new; end if;
 if new.stage<>old.stage then new.cycle=gen_random_uuid(); end if;
 end if;
 return new;
end $$;
create function public.lm_plan_entry() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if tg_op='UPDATE' and old.stage=new.stage and old.paused=new.paused then return new; end if;
 if new.stage='hot' and not new.paused and new.deal_id is null then
 insert into tasks(organization_id,contact_id,title,due_at,lead_cycle) values(new.organization_id,new.contact_id,'Evaluate opportunity and identify partners',now(),new.cycle) on conflict(lead_cycle) where lead_cycle is not null do nothing;
 end if;
 return new;
end $$;
create trigger lm_plan_entry after insert or update on public.relationships for each row execute function public.lm_plan_entry();
create trigger lm_entry before insert or update on public.relationships for each row execute function public.lm_entry();
alter table public.relationships add checked_at timestamptz;
create function public.lifecycle_tick() returns int language plpgsql security definer set search_path=public,pg_temp as $$
declare l record; r record; en uuid; s record; elapsed int; n int:=0; replied boolean;
begin
 for l in select a.*,v.next_at from relationships a join lead_schedule v on v.id=a.id join contacts c on c.organization_id=a.organization_id and c.id=a.contact_id
 where not a.paused and a.deal_id is null and a.stage<>'dormant' and c.quarantined_at is null
 and coalesce((select kind from activities where organization_id=a.organization_id and contact_id=a.contact_id and kind in ('contact_deleted','contact_restored') order by created_at desc,id desc limit 1),'')<>'contact_deleted'
 and (v.next_at<=now() or exists(select from lifecycle_rules x where x.organization_id=a.organization_id and x.stage=a.stage and x.enabled and x.created_at<=a.stage_entered_at and a.stage_entered_at+a.held+make_interval(days=>x.delay_days)<=now() and not exists(select from lifecycle_runs where cycle=a.cycle and rule_id=x.id)))
 order by a.checked_at nulls first limit 100 for update of a skip locked loop
 update relationships set checked_at=now() where id=l.id;
 n=n+1;
 select exists(select from email_messages where organization_id=l.organization_id and contact_id=l.contact_id and direction='inbound' and message_at>=l.stage_entered_at) into replied;
 for r in select * from lifecycle_rules where organization_id=l.organization_id and stage=l.stage and enabled and created_at<=l.stage_entered_at and l.stage_entered_at+l.held+make_interval(days=>delay_days)<=now() and not exists(select from lifecycle_runs where cycle=l.cycle and rule_id=lifecycle_rules.id) order by delay_days,created_at,id loop
 if r.condition='reply' and not replied or r.condition='no reply' and replied then continue; end if;
 if r.condition in ('task done','task open') and not exists(select from tasks where organization_id=l.organization_id and contact_id=l.contact_id and created_at>=l.stage_entered_at and (status='done')=(r.condition='task done')) then continue; end if;
 if r.action in ('long_term','warm','hot','dormant') and exists(select from lead_stage_history where relationship_id=l.id and new_stage=r.action and created_at>now()-interval '1 day' and old_stage is not null and (select count(*) from lead_stage_history where relationship_id=l.id and created_at>now()-interval '1 day')>=5) then
 -- Break automated loops without blocking manual corrections.
 update relationships set paused=true where id=l.id;
 exit;
 end if;
 if r.action in ('task','reminder') then
 insert into tasks(organization_id,contact_id,title,due_at) values(l.organization_id,l.contact_id,r.label,now());
 elsif r.action='assign' then
 insert into partner_links(organization_id,partner_id,contact_id,responsibility) values(l.organization_id,r.partner_id,l.contact_id,r.label) on conflict do nothing;
 elsif r.action='email workflow' then
 perform pg_advisory_xact_lock(hashtextextended(l.organization_id::text||l.contact_id::text,0));
 if exists(select from workflow_enrollments where organization_id=l.organization_id and contact_id=l.contact_id and status='active')
 or not exists(select from contacts where id=l.contact_id and organization_id=l.organization_id and lead_status='cleaned')
 or not exists(select from workflows where id=r.workflow_id and enabled and organization_id=l.organization_id)
 or not exists(select from workflow_steps where workflow_id=r.workflow_id and organization_id=l.organization_id and kind='email' and template_id is not null) then continue; end if;
 insert into workflow_enrollments(organization_id,workflow_id,contact_id,status,lead_cycle) values(l.organization_id,r.workflow_id,l.contact_id,'active',l.cycle) returning id into en;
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
commit;
