begin;
alter table public.tree_lanes add column definition text;
-- Keep the original commercial records and an immutable snapshot of every retired card.
insert into public.tree_history(organization_id,contact_id,card_id,description,snapshot)
select c.organization_id,c.contact_id,c.id,'Previous stage · '||c.lane,to_jsonb(c)||jsonb_build_object('record',to_jsonb(d))
from public.tree_cards c left join public.deals d on d.id=c.deal_id where c.pipeline='Deals';
update public.workflow_jobs set status='cancelled' where status in ('pending','processing') and enrollment_id in
(select e.id from public.workflow_enrollments e join public.tree_cards c on c.id=e.tree_card where c.pipeline='Deals');
update public.workflow_enrollments set status='stopped' where status='active' and tree_card in (select id from public.tree_cards where pipeline='Deals');
insert into public.tree_cards(organization_id,contact_id,pipeline,lane,paused_at,owners,handover)
select organization_id,contact_id,case when lane='won' then 'Clients' else 'Leads' end,
case when lane='won' then 'active' else 'dormant' end,now(),case when lane='won' then owners else '{}'::uuid[] end,handover
from public.tree_cards where pipeline='Deals' order by entered desc on conflict do nothing;
delete from public.tree_cards where pipeline='Deals';
delete from public.tree_lanes where pipeline='Deals';
insert into public.tree_lanes select (jsonb_populate_record(null::public.tree_lanes,to_jsonb(l)||'{"pipeline":"Network"}')).*
from public.tree_lanes l where pipeline='Partnerships';
-- A terminology change alone must not cancel existing sequences.
alter table public.tree_cards disable trigger tree_stop;
update public.tree_cards set pipeline='Network',revision=revision+1 where pipeline='Partnerships';
alter table public.tree_cards enable trigger tree_stop;
delete from public.tree_lanes where pipeline='Partnerships';
update public.tree_cards set suggestion=null where suggestion='Deals';
update public.tree_lanes set definition='Custom stage in '||pipeline where id ~ '^[0-9a-f-]{36}$';
update public.tree_lanes set destination='proposal_sent' where pipeline='Prospects' and destination='Deals';
create function public.stage_title(p text,k text) returns text language sql immutable as $$
select case p||'/'||k
when 'Prospects/qualified' then 'Prospect qualified'
when 'Prospects/introduction' then 'Introduction made'
when 'Prospects/meeting' then 'Meeting scheduled'
when 'Prospects/needs_identified' then 'Requirements established'
when 'Prospects/deal_ready' then 'Ready for Proposal'
when 'Prospects/proposal_sent' then 'Proposal sent'
when 'Clients/active' then 'Active Client'
when 'Clients/on_pause' then 'On Pause'
when 'Network/identified' then 'Network identified'
when 'Network/contacted' then 'Network outreach'
when 'Network/exploring' then 'Collaboration assessment'
when 'Network/negotiating' then 'Collaboration negotiation'
when 'Network/active' then 'Active Network'
when 'Investors/identified' then 'Investor identified'
when 'Investors/approached' then 'Investor approached'
when 'Investors/interested' then 'Investment interest'
when 'Investors/committed' then 'Investment committed'
when 'Leads/long_term' then 'Long-term'
when 'Leads/referred' then 'Referred Lead'
else initcap(replace(k,'_',' ')) end
$$;
update public.tree_lanes set label=case when label=initcap(replace(id,'_',' ')) then public.stage_title(pipeline,id)
else regexp_replace(regexp_replace(label,'\mpartnerships?\M','Network','gi'),'\mdeals?\M','Stage','gi') end
where pipeline not like 'Campaign · %';
create or replace function public.tree_seed(o uuid) returns void language sql security definer set search_path=public,pg_temp as $$
insert into tree_lanes(organization_id,pipeline,id,label,position,duration,mode,destination,approval)
select o,p,k,stage_title(p,k),i*10,
 case k when 'long_term' then coalesce(d.long_months,6) when 'warm' then coalesce(d.warm_months,3) end,
 case k when 'long_term' then 'automatic' when 'warm' then 'assisted' else 'manual' end,
 case k when 'long_term' then 'warm' when 'warm' then 'hot' when 'hot' then 'Prospects' when 'deal_ready' then 'proposal_sent' when 'proposal_sent' then 'Clients' end,
 k in ('warm','hot','deal_ready','proposal_sent')
from (values ('Leads','long_term warm hot dormant referred'),('Prospects','qualified introduction meeting needs_identified deal_ready proposal_sent'),('Clients','active on_pause'),('Network','identified contacted exploring negotiating active'),('Investors','identified approached interested due_diligence committed')) v(p,keys)
cross join lateral unnest(string_to_array(keys,' ')) with ordinality as a(k,i)
left join lifecycle_defaults d on d.organization_id=o on conflict do nothing
$$;
select public.tree_seed(id) from public.organizations;
create or replace function public.tree_import(r public.relationships) returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if r.deal_id is not null then return;end if;
 insert into tree_cards(organization_id,contact_id,pipeline,lane,entered,paused_at,held)
 values(r.organization_id,r.contact_id,case r.kind when 'lead' then 'Leads' when 'client' then 'Clients' when 'investor' then 'Investors' else 'Network' end,
 coalesce(r.stage,case when r.kind='client' then 'active' else 'identified' end),r.stage_entered_at,r.paused_at,r.held) on conflict do nothing;
end $$;

update public.tree_lanes l set position=b.position+1 from public.tree_lanes b
where l.organization_id=b.organization_id and l.pipeline=b.pipeline and
((l.pipeline='Clients' and l.id='on_pause' and b.id='active') or
(l.pipeline='Prospects' and l.id='proposal_sent' and b.id='deal_ready'));
insert into public.tree_history(organization_id,contact_id,card_id,description,snapshot)
select organization_id,contact_id,id,'Investment commitment requires Client review · moved to Due diligence',to_jsonb(c)
from public.tree_cards c where pipeline='Investors' and lane='committed';
update public.tree_cards set lane='due_diligence',paused_at=now(),blocked='Select a Client before confirming investment',revision=revision+1
where pipeline='Investors' and lane='committed';
create table public.contact_references(
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,
 contact_id uuid not null, target_id uuid not null, kind text not null check(kind in ('through','to','investment')),
 created_at timestamptz default clock_timestamp(), actor uuid default auth.uid(),
 check(contact_id<>target_id),
 foreign key(organization_id,contact_id) references public.contacts(organization_id,id) on delete cascade,
 foreign key(organization_id,target_id) references public.contacts(organization_id,id) on delete cascade);
create index reference_source on public.contact_references(organization_id,contact_id,kind);
create index reference_target on public.contact_references(organization_id,target_id,kind);
alter table public.contact_references enable row level security;
revoke all on public.contact_references from public,anon,authenticated;
grant select on public.contact_references to authenticated;
create policy workspace on public.contact_references for select to authenticated using(public.is_org_member(organization_id));
create function public.stage_guard() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
 new.label:=trim(new.label);
 if tg_op='UPDATE' and (old.pipeline,old.id,old.organization_id) is distinct from (new.pipeline,new.id,new.organization_id) then raise exception 'The stage key is permanent';end if;
 if new.pipeline='Deals' or new.pipeline='Partnerships' or new.label ~* '\m(deals?|partnerships?)\M' or lower(new.label) in ('partner','network','investor','lead','client','prospect','stage','workflow','contact','history') then raise exception 'Use a distinct stage name'; end if;
 if new.archived and new.id in ('referred','committed','on_pause','proposal_sent') then raise exception 'Core stage required';end if;
 if new.id ~ '^[0-9a-f-]{36}$' and nullif(trim(new.definition),'') is null then raise exception 'Explain this stage in Glossar';end if;
 if new.pipeline not like 'Campaign · %' and not new.archived and exists(select from tree_lanes where organization_id=new.organization_id and not archived and pipeline not like 'Campaign · %' and lower(trim(label))=lower(new.label) and (pipeline,id)<>(new.pipeline,new.id)) then raise exception 'Stage name already used';end if;
 if new.id in ('referred','on_pause') and (new.enabled or new.mode<>'manual') then raise exception 'This stage suspends automation';end if;
 return new;
end $$;
create trigger stage_guard before insert or update on public.tree_lanes for each row execute function public.stage_guard();
create or replace function public.tree_apply(o uuid, p jsonb, automatic boolean) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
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
 (c.pipeline is null and (dest.pipeline in ('Leads','Network','Clients','Investors') or dest.pipeline like 'Campaign · %'))
 or (coalesce(c.pipeline,'')='Leads' and dest.pipeline='Prospects' and c.lane='hot')
 or (coalesce(c.pipeline,'')='Prospects' and dest.pipeline in ('Leads','Clients'))
 ) then raise exception 'Follow Hot lead → Prospect → Client';end if;
 if c.pipeline is null and dest.pipeline='Clients' and exists(select from tree_cards where organization_id=o and contact_id=c.contact_id and pipeline in ('Leads','Prospects')) then raise exception 'Promote through the Prospect card';end if;
 if p?'owners' then c.owners:=array(select jsonb_array_elements_text(p->'owners')::uuid);end if;
 if dest.pipeline ='Prospects' and cardinality(c.owners)=0 then raise exception 'Select a Listmaker partner';end if;
 if dest.pipeline='Leads' then c.owners:='{}';end if;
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
 if dest.pipeline='Investors' and dest.id='committed' and not exists(
 select 1 from contact_references r join tree_cards t on t.contact_id=r.target_id and t.organization_id=o and t.pipeline='Clients'
 where r.organization_id=o and r.contact_id=c.contact_id and r.kind='investment') then raise exception 'Select Investment in on the contact card first';end if;

 if dest.id='referred' and changed and not exists(select 1 from contact_references where organization_id=o and contact_id=c.contact_id and kind='to' and id=(p->>'referral')::uuid and created_at>=transaction_timestamp() and actor=auth.uid()) then raise exception 'Choose Referred to on the contact card';end if;
 if dest.id in ('referred','on_pause') then c.paused_at:=coalesce(c.paused_at,now());end if;
 if dest.pipeline='Clients' and orig.pipeline='Prospects' and exists(select from tree_cards where organization_id=o and contact_id=c.contact_id and pipeline='Clients') then raise exception 'Client already exists';end if;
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
 elsif c.pipeline ='Prospects' and changed then
 update relationships set paused=true,deal_id=c.deal_id where organization_id=o and contact_id=c.contact_id and kind='lead' and deal_id is null;
 elsif c.pipeline in ('Network','Clients','Investors') and (orig.id is null or orig.pipeline='Prospects') then
 insert into relationships(organization_id,contact_id,kind) values(o,c.contact_id,case c.pipeline when 'Clients' then 'client' when 'Investors' then 'investor' else 'partnership' end) on conflict do nothing;
 end if;
 if nullif(trim(p->>'task'),'') is not null then
 insert into tasks(organization_id,contact_id,title,due_at) values(o,c.contact_id,p->>'task',coalesce((p->>'due')::timestamptz,now()));end if;
 why:=concat_ws(' · ',case when automatic then 'Autopilot' else 'Saved' end,case when changed then orig.pipeline||' / '||(select label from tree_lanes where organization_id=o and pipeline=orig.pipeline and id=orig.lane)||' →' end,c.pipeline,dest.label,p->>'clock',p->>'decision',p->>'task',
 case when orig.owners is distinct from c.owners then (select string_agg(email,', ' order by array_position(c.owners,id)) from auth.users where id=any(c.owners)) end);
 insert into tree_history(organization_id,contact_id,card_id,description,snapshot) values(o,c.contact_id,c.id,why,to_jsonb(c));
 return c.id;
end $$;
create or replace function public.save_tree_card(p_org uuid,p_card jsonb) returns uuid language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if not exists(select from organization_members where organization_id=p_org and user_id=auth.uid() and role in ('owner','admin','member')) then raise exception 'Member access required'; end if;
 return tree_apply(p_org,p_card,false);
end $$;

create function public.link_contact(p_org uuid,p_contact uuid,p_target uuid,p_kind text,p_revision int)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare c tree_cards; t tree_cards; a text; b text; msg text; ref uuid;
begin
 if not exists(select from organization_members where organization_id=p_org and user_id=auth.uid() and role in ('owner','admin','member')) then raise exception 'Member access required';end if;
 perform 1 from contacts where organization_id=p_org and id in (p_contact,p_target) and quarantined_at is null order by id for update;
 if (select count(*) from contacts x where organization_id=p_org and id in (p_contact,p_target) and quarantined_at is null and coalesce((select kind from activities where organization_id=p_org and contact_id=x.id and kind in ('contact_deleted','contact_restored') order by created_at desc,id desc limit 1),'')<>'contact_deleted')<>2 then raise exception 'Choose two available contacts';end if;
 select * into strict c from tree_cards where organization_id=p_org and contact_id=p_contact and
 (case when p_kind='investment' then pipeline='Investors' else pipeline in ('Leads','Prospects') end) for update;
 if c.revision is distinct from p_revision then raise exception 'Refresh this contact first';end if;
 select * into t from tree_cards where organization_id=p_org and contact_id=p_target and pipeline=case when p_kind='investment' then 'Clients' else 'Network' end for update;
 if t.id is null or (p_kind<>'investment' and t.lane<>'active') then raise exception 'Choose a Client or active Network contact';end if;
 if p_kind='to' and c.lane='referred' then raise exception 'Already referred';end if;
 insert into contact_references(organization_id,contact_id,target_id,kind) values(p_org,p_contact,p_target,p_kind) returning id into ref;
 if p_kind='to' then
 perform tree_apply(p_org,jsonb_build_object('id',c.id,'revision',c.revision,'pipeline','Leads','lane','referred','referral',ref,'clock','pause','owners','[]'::jsonb),false);
 update tree_cards set paused_at=now(),revision=revision+1,suggestion=null where organization_id=p_org and contact_id=p_contact and paused_at is null;
 update workflow_jobs set status='cancelled' where status in ('pending','processing') and enrollment_id in(select id from workflow_enrollments where organization_id=p_org and contact_id=p_contact);
 update workflow_enrollments set status='stopped' where organization_id=p_org and contact_id=p_contact and status='active';
 end if;
 select coalesce(nullif(trim(concat_ws(' ',first_name,last_name)),''),email,id::text) into a from contacts where id=p_contact;
 select coalesce(nullif(trim(concat_ws(' ',first_name,last_name)),''),email,id::text) into b from contacts where id=p_target;
 msg:=a||case p_kind when 'to' then ' · Referred to · ' when 'through' then ' · Referred through · ' else ' · Investment in · ' end||b;
 insert into tree_history(organization_id,contact_id,card_id,description,snapshot) values(p_org,p_contact,c.id,msg,to_jsonb(c)),(p_org,p_target,t.id,msg,to_jsonb(t));
end $$;
revoke all on function public.link_contact(uuid,uuid,uuid,text,int) from public,anon;
grant execute on function public.link_contact(uuid,uuid,uuid,text,int) to authenticated;
create function public.hold_referred() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.lane in ('referred','on_pause') or exists(select from tree_cards where organization_id=new.organization_id and contact_id=new.contact_id and lane='referred' and id<>new.id) then new.paused_at:=coalesce(new.paused_at,now());end if;
 return new;
end $$;
create trigger hold_referred before insert or update on public.tree_cards for each row execute function public.hold_referred();
create or replace function public.tree_opt_out() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.status='active' then perform 1 from contacts where organization_id=new.organization_id and id=new.contact_id for update;end if;
 if new.status='active' and (exists(select from tree_history where organization_id=new.organization_id and contact_id=new.contact_id and snapshot->>'decision'='unsubscribe') or exists(select from tree_cards where organization_id=new.organization_id and contact_id=new.contact_id and pipeline='Leads' and lane in ('dormant','referred'))) then raise exception 'Contact opted out or inactive';end if;
 return new;
end $$;
create or replace function public.tree_sync() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if tg_op='INSERT' then perform tree_import(new);
 elsif new.kind='lead' and new.deal_id is null and (new.stage<>old.stage or new.paused<>old.paused) then
 update tree_cards set lane=case when old.stage<>new.stage then new.stage else lane end,
 entered=case when old.stage<>new.stage then new.stage_entered_at else entered end,
 completed=case when old.stage<>new.stage then '{}'::text[] else completed end,
 decision=case when old.stage<>new.stage then null else decision end,
 paused_at=new.paused_at,held=new.held,revision=revision+1,suggestion=null
 where organization_id=new.organization_id and contact_id=new.contact_id and pipeline='Leads' and lane<>'referred'
 and (old.stage<>new.stage or (paused_at is not null)<>new.paused) and pg_trigger_depth()=1;
 end if;return new;
end $$;
create or replace view public.lead_schedule with(security_invoker=true) as select r.id,r.organization_id,r.contact_id,r.kind,r.stage,r.stage_entered_at,r.long_months,r.warm_months,r.created_at,r.paused,r.paused_at,r.held,r.cycle,r.deal_id,null::timestamptz next_at from public.relationships r where kind='lead' and not exists(select from public.tree_cards c where c.organization_id=r.organization_id and c.contact_id=r.contact_id and (c.pipeline='Prospects' or c.lane='referred'));
-- Direct imports, legacy rules and contact edits also write to the automatic log.
create function public.record_stage_activity() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare msg text; person uuid;
begin
 if tg_table_name='contacts' then
  person:=new.id;
  msg:=case when tg_op='INSERT' then 'Contact created' else 'Contact updated' end;
 elsif tg_table_name='relationships' then
  person:=new.contact_id;
 
  if exists(select from tree_cards where organization_id=new.organization_id and contact_id=person and ((new.kind='lead' and pipeline in ('Leads','Prospects','Clients')) or (new.kind='client' and pipeline='Clients') or (new.kind='investor' and pipeline='Investors') or (new.kind='partnership' and pipeline='Network'))) then return new;end if;
  msg:=case new.kind when 'lead' then 'Lead · '||stage_title('Leads',new.stage) when 'partnership' then 'Network' else initcap(new.kind) end;
 else
  person:=new.contact_id;
  if person is null then return new;end if;
  if tg_op='UPDATE' and (new.title,new.status,new.due_at) is not distinct from (old.title,old.status,old.due_at) then return new;end if;
  msg:=concat_ws(' · ','Task',new.title,new.status);
 end if;
 insert into tree_history(organization_id,contact_id,description) values(new.organization_id,person,msg);
 return new;
end $$;
create trigger log_contact after insert or update on public.contacts for each row execute function public.record_stage_activity();
create trigger log_classification after insert on public.relationships for each row execute function public.record_stage_activity();
create trigger log_task after insert or update on public.tasks for each row execute function public.record_stage_activity();
create function public.pause_removed_contact() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if new.kind='contact_deleted' then
 update tree_cards set paused_at=now(),revision=revision+1 where organization_id=new.organization_id and contact_id=new.contact_id and paused_at is null;
 update workflow_jobs set status='cancelled' where status in ('pending','processing') and enrollment_id in (select id from workflow_enrollments where organization_id=new.organization_id and contact_id=new.contact_id);
 update workflow_enrollments set status='stopped' where organization_id=new.organization_id and contact_id=new.contact_id and status='active';
 update relationships set paused=true where organization_id=new.organization_id and contact_id=new.contact_id and kind='lead' and deal_id is null and not paused;
 end if;
 return new;
end $$;
create trigger pause_removed_contact after insert on public.activities for each row execute function public.pause_removed_contact();
notify pgrst,'reload schema';
commit;
