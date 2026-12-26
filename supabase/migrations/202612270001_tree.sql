begin;
-- A lane is workspace-specific. Stable keys survive renaming and reordering.
create table public.tree_lanes(
 organization_id uuid references public.organizations on delete cascade,
 pipeline text, id text, label text not null check(length(trim(label))>0),
 position int default 0, colour text default '#287967', archived boolean default false,
 duration int check(duration between 1 and 3650), unit text default 'months' check(unit in ('days','weeks','months')),
 mode text not null default 'manual' check(mode in ('manual','assisted','automatic')),
 destination text, fallback text, signal text default 'elapsed', approval boolean default false,
 steps jsonb not null default '[]' check(jsonb_typeof(steps)='array'), enabled boolean default false,
 primary key(organization_id,pipeline,id));
create table public.tree_cards(
 id uuid primary key default gen_random_uuid(), organization_id uuid, contact_id uuid not null,
 pipeline text not null, lane text not null, entered timestamptz not null default now(),
 revision int not null default 1, owners uuid[] not null default '{}', handover text default '',
 deal_id uuid, paused_at timestamptz, held interval not null default interval '0',
 override_days int check(override_days between 0 and 36500), extension int not null default 0 check(extension>=0),
 decision text, completed text[] default '{}', suggestion text, blocked text,
 foreign key(organization_id,contact_id) references public.contacts(organization_id,id) on delete cascade,
 foreign key(organization_id,pipeline,lane) references public.tree_lanes,
 foreign key(organization_id,deal_id) references public.deals(organization_id,id),
 check(pipeline not in ('Prospects','Deals') or cardinality(owners)>0 or deal_id is not null));
create unique index tree_active on public.tree_cards(organization_id,contact_id,(case when pipeline in ('Leads','Prospects') then 'sales' else pipeline end)) where pipeline<>'Deals';
create unique index tree_deal on public.tree_cards(deal_id);
create table public.tree_history(id uuid primary key default gen_random_uuid(),organization_id uuid references public.organizations on delete cascade,
 contact_id uuid, card_id uuid, actor uuid default auth.uid(), happened timestamptz default clock_timestamp(),
 description text, snapshot jsonb);
create index tree_log on public.tree_history(organization_id,contact_id,happened);
do $$ declare t text; begin
 foreach t in array array['tree_cards','tree_lanes','tree_history'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant select on public.%I to authenticated',t);
 execute format('create policy workspace on public.%I for select to authenticated using(public.is_org_member(organization_id))',t);
 end loop;
end $$;
grant insert,update on public.tree_lanes to authenticated;
create policy edit_tree on public.tree_lanes for all to authenticated using(exists(select from public.organization_members m where m.organization_id=tree_lanes.organization_id and m.user_id=auth.uid() and m.role in ('admin','owner')));
create function public.tree_versions() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.archived and (new.id in ('long_term','warm','hot','dormant','qualified','new','won','lost','active','identified','deal_ready') or exists(select from tree_cards where organization_id=new.organization_id and pipeline=new.pipeline and lane=new.id)) then raise exception 'Move cards first. Core stages must remain available.'; end if;
 insert into tree_history(organization_id,description,snapshot) values(new.organization_id,new.pipeline||' · '||new.label,to_jsonb(new));
 return new;
end $$;
create function public.tree_seed(o uuid) returns void language sql security definer set search_path=public,pg_temp as $$
insert into tree_lanes(organization_id,pipeline,id,label,position,duration,mode,destination,approval)
select o,p,k,initcap(replace(k,'_',' ')),i*10,
 case k when 'long_term' then coalesce(d.long_months,6) when 'warm' then coalesce(d.warm_months,3) end,
 case k when 'long_term' then 'automatic' when 'warm' then 'assisted' else 'manual' end,
 case k when 'long_term' then 'warm' when 'warm' then 'hot' when 'hot' then 'Prospects' when 'deal_ready' then 'Deals' when 'won' then 'Clients' end,
 k in ('warm','hot','deal_ready','won')
from (values ('Leads','long_term warm hot dormant'),('Prospects','qualified introduction meeting needs_identified deal_ready'),('Deals','new qualified proposal negotiation won lost'),('Clients','active'),('Partnerships','identified contacted exploring negotiating active'),('Investors','identified approached interested due_diligence committed')) v(p,keys)
cross join lateral unnest(string_to_array(keys,' ')) with ordinality as a(k,i)
left join lifecycle_defaults d on d.organization_id=o on conflict do nothing
$$;
select public.tree_seed(id) from public.organizations;
create function public.tree_org() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$begin perform tree_seed(new.id);return new;end$$;
create trigger tree_org after insert on public.organizations for each row execute function public.tree_org();
create trigger tree_versions after insert or update on public.tree_lanes for each row execute function public.tree_versions();
create function public.tree_team(p_org uuid) returns table(id uuid,email text) language sql stable security definer set search_path=public,pg_temp as $$
select u.id,u.email::text from organization_members m join auth.users u on u.id=m.user_id where m.organization_id=p_org and m.role in ('admin','member','owner') and is_org_member(p_org)
$$;
-- Import only existing classifications. Never infer approval from an ABC value.
create function public.tree_import(r public.relationships) returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if r.deal_id is not null then return;end if;
 insert into tree_cards(organization_id,contact_id,pipeline,lane,entered,paused_at,held)
 values(r.organization_id,r.contact_id,case r.kind when 'lead' then 'Leads' when 'client' then 'Clients' when 'investor' then 'Investors' else 'Partnerships' end,
 coalesce(r.stage,case when r.kind='client' then 'active' else 'identified' end),r.stage_entered_at,r.paused_at,r.held) on conflict do nothing;
end $$;
select public.tree_import(r) from public.relationships r;
insert into public.tree_cards(organization_id,contact_id,pipeline,lane,deal_id)
select d.organization_id,d.contact_id,'Deals',case when d.stage in ('qualified','proposal','negotiation','won','lost') then d.stage else 'new' end,d.id from public.deals d join public.contacts c on c.id=d.contact_id and c.organization_id=d.organization_id;
create function public.tree_sync() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if tg_op='INSERT' then perform tree_import(new);
 elsif new.kind='lead' and new.deal_id is null and (new.stage<>old.stage or new.paused<>old.paused) then
 update tree_cards set lane=case when old.stage<>new.stage then new.stage else lane end,
 entered=case when old.stage<>new.stage then new.stage_entered_at else entered end,
 completed=case when old.stage<>new.stage then '{}'::text[] else completed end,
 decision=case when old.stage<>new.stage then null else decision end,
 paused_at=new.paused_at,held=new.held,revision=revision+1,suggestion=null
 where organization_id=new.organization_id and contact_id=new.contact_id and pipeline='Leads'
 and (old.stage<>new.stage or (paused_at is not null)<>new.paused) and pg_trigger_depth()=1;
 end if;return new;
end $$;
create trigger tree_sync after insert or update on public.relationships for each row execute function public.tree_sync();
-- Replace only the old calendar promotion. Existing task and email rules remain installed.
alter function public.lifecycle_tick() rename to legacy_rule_tick;
create or replace view public.lead_schedule with(security_invoker=true) as select r.id,r.organization_id,r.contact_id,r.kind,r.stage,r.stage_entered_at,r.long_months,r.warm_months,r.created_at,r.paused,r.paused_at,r.held,r.cycle,r.deal_id,null::timestamptz next_at from public.relationships r where kind='lead' and not exists(select from public.tree_cards c where c.organization_id=r.organization_id and c.contact_id=r.contact_id and c.pipeline='Prospects');
create view public.tree_schedule with(security_invoker=true) as
select c.*,l.mode,l.destination,l.signal,l.approval,l.label,
 c.entered+c.held+make_interval(days=>c.extension)+
 case when c.override_days=0 then null when c.override_days>0 then make_interval(days=>c.override_days)
 when c.pipeline='Leads' and c.lane='long_term' and r.long_months is not null then make_interval(months=>r.long_months)
 when c.pipeline='Leads' and c.lane='warm' and r.warm_months is not null then make_interval(months=>r.warm_months)
 when l.unit='months' then make_interval(months=>l.duration) else make_interval(days=>l.duration*(case when l.unit='weeks' then 7 else 1 end)) end
 +coalesce(now()-c.paused_at,interval '0') as due
from public.tree_cards c join public.tree_lanes l on (l.organization_id,l.pipeline,l.id)=(c.organization_id,c.pipeline,c.lane)
left join public.relationships r on r.organization_id=c.organization_id and r.contact_id=c.contact_id and r.kind='lead';
grant select on public.tree_schedule to authenticated;
revoke update(deal_id) on public.relationships from authenticated;
revoke insert on public.deals from authenticated;
-- Stage, ownership and identity changes go through the guarded transition.
create function public.tree_deal_guard() returns trigger language plpgsql set search_path='' as $$
begin
 if current_user in ('authenticated','anon') and (new.stage,new.contact_id,new.company_id) is distinct from (old.stage,old.contact_id,old.company_id) then raise exception 'Move this deal from the board';end if;
 return new;
end $$;
create trigger tree_deal_guard before update on public.deals for each row execute function public.tree_deal_guard();
create function public.tree_apply(o uuid, p jsonb, automatic boolean) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
declare c tree_cards; orig tree_cards; person contacts; dest tree_lanes; changed boolean; why text; usr uuid;
begin
 if p->>'id' is not null then
 select * into strict c from tree_cards where organization_id=o and id=(p->>'id')::uuid for update;
 if c.revision is distinct from (p->>'revision')::int then raise exception 'Card changed. Refresh and try again.'; end if;
 orig:=c;
 else
 c.id:=gen_random_uuid();c.organization_id:=o;c.contact_id:=(p->>'contact_id')::uuid;c.owners:='{}';c.handover:='';c.revision:=0;
 end if;
 select * into strict person from contacts where id=c.contact_id and organization_id=o and quarantined_at is null;
 if coalesce((select kind from activities where organization_id=o and contact_id=c.contact_id and kind in ('contact_deleted','contact_restored') order by created_at desc,id desc limit 1),'')='contact_deleted' then raise exception 'Restore contact first';end if;
 select * into strict dest from tree_lanes where organization_id=o and pipeline=coalesce(p->>'pipeline',c.pipeline) and id=coalesce(p->>'lane',c.lane) and not archived;
 changed:=(c.pipeline,c.lane) is distinct from (dest.pipeline,dest.id);
 if c.pipeline is distinct from dest.pipeline and not (
 (c.pipeline is null and (dest.pipeline in ('Leads','Partnerships','Clients','Investors') or dest.pipeline like 'Campaign · %'))
 or (coalesce(c.pipeline,'')='Leads' and dest.pipeline='Prospects' and c.lane='hot')
 or (coalesce(c.pipeline,'')='Prospects' and dest.pipeline in ('Leads','Deals'))
 ) then raise exception 'Follow Hot lead → Prospect → Deal';end if;
 if p?'owners' then c.owners:=array(select jsonb_array_elements_text(p->'owners')::uuid);end if;
 if dest.pipeline in ('Prospects','Deals') and cardinality(c.owners)=0 then raise exception 'Select a Listmaker partner';end if;
 foreach usr in array c.owners loop
 if not exists(select from organization_members where organization_id=o and user_id=usr and role in ('member','admin','owner')) then raise exception 'Choose a current workspace member';end if;
 end loop;
 c.handover:=coalesce(p->>'handover',c.handover);
 if changed or p->>'clock'='reset' then
 c.entered:=now();c.held:=interval '0';c.override_days:=null;c.extension:=0;
 c.completed:='{}';c.suggestion:=null;c.decision:=null;c.blocked:=null;
 if c.paused_at is not null then c.paused_at:=now(); end if;
 end if;
 if p?'days' then c.override_days:=nullif(p->>'days','')::int;end if;
 c.extension:=c.extension+coalesce((p->>'extend')::int,0);
 if p?'decision' and nullif(p->>'decision','') is distinct from c.decision then c.decision:=nullif(p->>'decision','');c.suggestion:=null;end if;
 if p->>'clock'='pause' and c.paused_at is null then c.paused_at:=now();
 elsif p->>'clock'='resume' and c.paused_at is not null then c.held:=c.held+now()-c.paused_at;c.paused_at:=null;end if;
 if c.pipeline='Prospects' and dest.pipeline='Deals' then
 if nullif(trim(p->>'title'),'') is null then raise exception 'Name this opportunity'; end if;
 insert into deals(organization_id,contact_id,company_id,title,stage,value) values(o,person.id,person.company_id,p->>'title','new',coalesce((p->>'value')::numeric,0)) returning id into c.deal_id;
 elsif dest.pipeline='Deals' and changed then
 update deals set stage=case when dest.id in ('new','qualified','proposal','negotiation','won','lost') then dest.id else 'negotiation' end where id=c.deal_id and organization_id=o;
 end if;
 if c.pipeline='Prospects' and dest.pipeline='Deals' and dest.id<>'new' then raise exception 'Start with a new deal';end if;
 c.pipeline:=dest.pipeline;c.lane:=dest.id;c.revision:=c.revision+1;
 if orig.id is null then insert into tree_cards select c.*;
 else update tree_cards set (pipeline,lane,entered,revision,owners,handover,deal_id,paused_at,held,override_days,extension,decision,completed,suggestion,blocked)=
 (c.pipeline,c.lane,c.entered,c.revision,c.owners,c.handover,c.deal_id,c.paused_at,c.held,c.override_days,c.extension,c.decision,c.completed,c.suggestion,c.blocked) where id=c.id;
 end if;
 if c.pipeline='Leads' then
 insert into relationships(organization_id,contact_id,kind,stage,paused)
 values(o,c.contact_id,'lead',case when c.lane in ('warm','hot','long_term','dormant') then c.lane else 'dormant' end,c.paused_at is not null)
 on conflict(organization_id,contact_id,kind) do update set stage=excluded.stage, paused=excluded.paused where relationships.deal_id is null;
 -- A custom stage has no legacy equivalent. Retain its own clock and key.
 update tree_cards set lane=c.lane, entered=c.entered,held=c.held,paused_at=c.paused_at,revision=c.revision where id=c.id;
 elsif c.pipeline in ('Prospects','Deals') and changed then
 update relationships set paused=true,deal_id=c.deal_id where organization_id=o and contact_id=c.contact_id and kind='lead' and deal_id is null;
 elsif c.pipeline in ('Partnerships','Clients','Investors') and orig.id is null then
 insert into relationships(organization_id,contact_id,kind) values(o,c.contact_id,case c.pipeline when 'Clients' then 'client' when 'Investors' then 'investor' else 'partnership' end) on conflict do nothing;
 end if;
 if nullif(trim(p->>'task'),'') is not null then
 insert into tasks(organization_id,contact_id,title,due_at) values(o,c.contact_id,p->>'task',coalesce((p->>'due')::timestamptz,now()));end if;
 why:=concat_ws(' · ',case when automatic then 'Autopilot' else 'Saved' end,case when changed then orig.pipeline||' / '||orig.lane||' →' end,c.pipeline,dest.label,p->>'clock',p->>'decision',p->>'task',
 case when orig.owners is distinct from c.owners then (select string_agg(email,', ' order by array_position(c.owners,id)) from auth.users where id=any(c.owners)) end);
 insert into tree_history(organization_id,contact_id,card_id,description,snapshot) values(o,c.contact_id,c.id,why,to_jsonb(c));
 return c.id;
end $$;
create function public.save_tree_card(p_org uuid,p_card jsonb) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not exists(select from organization_members where organization_id=p_org and user_id=auth.uid() and role in ('owner','admin','member')) then raise exception 'Member access required'; end if;
 return tree_apply(p_org,p_card,false);
end $$;
alter table public.workflow_enrollments add column tree_card uuid references public.tree_cards on delete set null;
create unique index tree_one_sequence on public.workflow_enrollments(tree_card,workflow_id) where tree_card is not null;
create function public.tree_stop() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if old.lane<>new.lane or old.pipeline<>new.pipeline or new.paused_at is not null or new.decision in ('out of office','rejected','unsubscribe') then
 update workflow_jobs set status='cancelled' where status='pending' and enrollment_id in (select id from workflow_enrollments where organization_id=new.organization_id and contact_id=new.contact_id and (tree_card=new.id or new.decision='unsubscribe' or (new.pipeline='Leads' and new.lane='dormant')));
 update workflow_enrollments set status='stopped' where status='active' and organization_id=new.organization_id and contact_id=new.contact_id and (tree_card=new.id or new.decision='unsubscribe' or (new.pipeline='Leads' and new.lane='dormant'));
 end if;
 return new;
end $$;
create trigger tree_stop after update of lane,pipeline,paused_at,decision on public.tree_cards for each row execute function public.tree_stop();
create function public.tree_launch(p_org uuid,p_id uuid,p_revision int,p_flow uuid) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare c tree_cards; en uuid; s record; elapsed int:=0;
begin
 if not is_org_writer(p_org) then raise exception 'Workspace access required';end if;
 select * into strict c from tree_cards where id=p_id and organization_id=p_org and revision=p_revision for update;
 if coalesce((select kind from activities where organization_id=p_org and contact_id=c.contact_id and kind in ('contact_deleted','contact_restored') order by created_at desc,id desc limit 1),'')='contact_deleted' or c.paused_at is not null or c.lane='dormant' or c.decision in ('rejected','out of office','unsubscribe')
 or exists(select from tree_history where organization_id=p_org and contact_id=c.contact_id and snapshot->>'decision'='unsubscribe')
 or exists(select from tree_cards where organization_id=p_org and contact_id=c.contact_id and pipeline='Leads' and lane='dormant')
 or not exists(select from contacts where id=c.contact_id and organization_id=p_org and quarantined_at is null and lead_status='cleaned' and email is not null)
 or not exists(select from workflows where organization_id=p_org and id=p_flow and enabled)
 or not exists(select from workflow_steps where organization_id=p_org and workflow_id=p_flow)
 or exists(select from workflow_enrollments where organization_id=p_org and contact_id=c.contact_id and (status='active' or (tree_card=p_id and workflow_id=p_flow)))
 then raise exception 'Check cleaning, email, suppression, active workflows and previous sends.';end if;
 insert into workflow_enrollments(organization_id,contact_id,workflow_id,status,tree_card) values(p_org,c.contact_id,p_flow,'active',p_id) returning id into en;
 for s in select * from workflow_steps where organization_id=p_org and workflow_id=p_flow order by step_order loop
 elapsed:=elapsed+s.delay_days;
 insert into workflow_jobs(organization_id,enrollment_id,step_id,run_at,idempotency_key) values(p_org,en,s.id,now()+make_interval(days=>elapsed),en::text||':'||s.id::text);
 end loop;
 insert into tree_history(organization_id,contact_id,card_id,description) values(p_org,c.contact_id,c.id,'Approved sequence · '||(select name from workflows where id=p_flow));
end $$;
revoke all on function public.tree_launch(uuid,uuid,int,uuid) from public,anon;
grant execute on function public.tree_launch(uuid,uuid,int,uuid) to authenticated;
create function public.lifecycle_tick() returns int language plpgsql security definer set search_path=public,pg_temp as $$
declare x record; s jsonb; i int; step_key text; target text; n int; passes boolean; action text;
begin
 n:=legacy_rule_tick();
 for x in select v.*,l.steps,l.enabled,l.fallback from tree_schedule v join tree_lanes l on (v.organization_id,v.pipeline,v.lane)=(l.organization_id,l.pipeline,l.id)
 join contacts t on t.id=v.contact_id and t.organization_id=v.organization_id
 where v.paused_at is null and t.quarantined_at is null and (l.enabled or (v.mode<>'manual' and v.suggestion is null and (v.due<=now() or v.decision is not null)))
 and coalesce((select kind from activities where organization_id=v.organization_id and contact_id=v.contact_id and kind in ('contact_deleted','contact_restored') order by created_at desc,id desc limit 1),'')<>'contact_deleted'
 loop
 begin
 perform 1 from tree_cards where id=x.id and revision=x.revision for update skip locked;
 if not found then continue;end if;
 i:=0;
 if x.enabled then
 for s in select * from jsonb_array_elements(x.steps) loop
 i:=i+1;
 step_key:=coalesce(s->>'id',i::text);if step_key=any(x.completed) then continue;end if;
 if x.entered+x.held+make_interval(days=>(s->>'days')::int)>now() then continue;end if;
 if s->>'when'<>'always' and (s->>'when') is distinct from x.decision then continue;end if;
 action:=s->>'title';
 if s->>'type'='task' then
 insert into tasks(organization_id,contact_id,title,due_at) values(x.organization_id,x.contact_id,action,now());
 else update tree_cards set suggestion=action where id=x.id;end if;
 update tree_cards set completed=array_append(completed,step_key) where id=x.id;
 insert into tree_history(organization_id,contact_id,card_id,description) values(x.organization_id,x.contact_id,x.id,'Workflow · '||action);
 end loop;
 end if;
 if x.mode='manual' or x.suggestion is not null then continue;end if;
 passes:=case when x.signal='elapsed' then coalesce(x.due<=now(),false) else coalesce(x.signal=x.decision,false) end;
 target:=case when passes then x.destination when x.due<=now() then x.fallback end;
 if target is null or target=x.lane then continue;end if;
 if (select count(*) from tree_history where card_id=x.id and happened>now()-interval '1 day' and description like 'Autopilot%')>=5 then
 update tree_cards set suggestion='Review repeated moves' where id=x.id;continue;end if;
 if x.mode='automatic' and not x.approval and exists(select from tree_lanes where organization_id=x.organization_id and pipeline=x.pipeline and id=target and not archived) then
 perform tree_apply(x.organization_id,jsonb_build_object('id',x.id,'revision',x.revision,'lane',target),true);
 else update tree_cards set suggestion=target where id=x.id;end if;
 n:=n+1;
 exception when others then update tree_cards set blocked=sqlerrm where id=x.id;
 end;
 end loop;return n;
end $$;
revoke all on function public.tree_seed(uuid),public.tree_import(public.relationships),public.tree_apply(uuid,jsonb,boolean),public.lifecycle_tick(),public.tree_team(uuid),public.save_tree_card(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.lifecycle_tick() to service_role;
grant execute on function public.tree_team(uuid),public.save_tree_card(uuid,jsonb) to authenticated;
-- Block all automated sends after an explicit opt-out, including legacy sequences.
create function public.tree_opt_out() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.status='active' and (exists(select from tree_history where organization_id=new.organization_id and contact_id=new.contact_id and snapshot->>'decision'='unsubscribe') or exists(select from tree_cards where organization_id=new.organization_id and contact_id=new.contact_id and pipeline='Leads' and lane='dormant')) then raise exception 'Contact opted out or dormant';end if;
 return new;
end $$;
create trigger tree_opt_out before insert or update of status on public.workflow_enrollments for each row execute function public.tree_opt_out();
notify pgrst,'reload schema';
commit;
