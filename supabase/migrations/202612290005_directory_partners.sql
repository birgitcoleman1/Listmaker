begin;
-- Convert only unique email matches. Keep unresolved IDs for explicit reassignment.
create temporary table owner_changes on commit drop as
select c.id, array_agg(coalesce(m.partner,entry.uid) order by entry.pos) as replacement,
 bool_or(m.partner is null) as unresolved
from public.tree_cards c cross join lateral unnest(c.owners) with ordinality entry(uid,pos)
left join auth.users u on u.id=entry.uid
left join lateral (
 select (array_agg(p.id))[1] as partner from public.partners p
 where p.organization_id=c.organization_id and lower(trim(p.email))=lower(trim(u.email)) and nullif(trim(p.email),'') is not null
 having count(*)=1
) m on true
where c.pipeline in ('Clients','Prospects') and exists(select from unnest(c.owners) o where not exists(select from public.partners p where p.id=o and p.organization_id=c.organization_id))
group by c.id;
insert into public.tree_history(organization_id,contact_id,card_id,description,snapshot)
select c.organization_id,c.contact_id,c.id,case when x.unresolved then 'Partner reassignment required' else 'Matched Essentials partners by email' end,to_jsonb(c)
from public.tree_cards c join owner_changes x using(id);
update public.tree_cards c set owners=x.replacement,revision=revision+1 from owner_changes x where x.id=c.id;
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
 (c.pipeline is null and (dest.pipeline in ('Leads','Prospects','Network','Clients','Investors') or dest.pipeline like 'Campaign · %'))
 or (coalesce(c.pipeline,'')='Leads' and dest.pipeline='Prospects')
 or (coalesce(c.pipeline,'')='Prospects' and dest.pipeline in ('Leads','Clients'))
 ) then raise exception 'Follow Lead → Prospect → Client';end if;
 if c.pipeline is null and dest.pipeline='Clients' and exists(select from tree_cards where organization_id=o and contact_id=c.contact_id and pipeline in ('Leads','Prospects')) then raise exception 'Promote through the Prospect card';end if;
 if p?'owners' then c.owners:=array(select jsonb_array_elements_text(p->'owners')::uuid);end if;
 if dest.pipeline ='Prospects' and cardinality(c.owners)=0 then raise exception 'Select a partner from Essentials';end if;
 if dest.pipeline='Leads' then c.owners:='{}';end if;
 foreach usr in array c.owners loop
 if not exists(select from partners where organization_id=o and id=usr) then raise exception 'Choose a partner from Essentials';end if;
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
 case when orig.owners is distinct from c.owners then (select string_agg(name,', ' order by array_position(c.owners,id)) from partners where organization_id=o and id=any(c.owners)) end);
 insert into tree_history(organization_id,contact_id,card_id,description,snapshot) values(o,c.contact_id,c.id,why,to_jsonb(c));
 return c.id;
end $$;
notify pgrst,'reload schema';
commit;
