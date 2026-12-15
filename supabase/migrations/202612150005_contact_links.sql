-- Listmaker: reciprocal links and transactional contact splitting.
begin;
create table if not exists public.contact_links (
 organization_id uuid not null,
 a uuid not null,
 b uuid not null,
 primary key(organization_id,a,b),
 check(a<b),
 foreign key(organization_id,a) references public.contacts(organization_id,id) on delete cascade,
 foreign key(organization_id,b) references public.contacts(organization_id,id) on delete cascade
);
alter table public.contact_links enable row level security;
revoke all on public.contact_links from public,anon,authenticated;
grant select on public.contact_links to authenticated;
drop policy if exists contact_links_read on public.contact_links;
create policy contact_links_read on public.contact_links for select to authenticated using(public.is_org_member(organization_id));

create or replace function public.set_contact_link(p_org uuid,p_left uuid,p_right uuid,p_link boolean)
returns void language plpgsql security definer set search_path='' as $fn$
declare x uuid:=least(p_left,p_right); y uuid:=greatest(p_left,p_right);
begin
 if public.is_org_writer(p_org) is not true then raise exception 'Write access required'; end if;
 if x=y or x is null then raise exception 'Choose two different contacts'; end if;
 perform pg_advisory_xact_lock(hashtextextended('contact-links:'||p_org::text,0));
 if not p_link then
  delete from public.contact_links where organization_id=p_org and a=x and b=y;
  return;
 end if;
 if exists(select 1 from public.contact_links where organization_id=p_org and a=x and b=y) then return; end if;
 if exists(select 1 from public.contacts c where c.organization_id=p_org and c.id in (x,y) and
   (select count(*) from public.contact_links l where l.organization_id=p_org and c.id in (l.a,l.b))>=3)
 then raise exception 'One of these contacts already has three links.';end if;
 insert into public.contact_links(organization_id,a,b) values(p_org,x,y);
end $fn$;
revoke all on function public.set_contact_link(uuid,uuid,uuid,boolean) from public,anon;
grant execute on function public.set_contact_link(uuid,uuid,uuid,boolean) to authenticated;

create or replace function public.split_contact_cards(p_org uuid,p_id uuid,p_original text,p_people jsonb,p_notes text,p_remaining text)
returns uuid[] language plpgsql security definer set search_path='' as $fn$
declare src public.contacts%rowtype; n int; i int; j int; f text; lastpart text; ids uuid[]:='{}'; matches uuid[]; target uuid;
begin
 if public.is_org_writer(p_org) is not true then raise exception 'Write access required'; end if;
 perform pg_advisory_xact_lock(hashtextextended('contact-links:'||p_org::text,0));
 select * into src from public.contacts where organization_id=p_org and id=p_id for update;
 if not found or trim(concat_ws(' ',src.first_name,src.last_name)) is distinct from p_original or src.notes is distinct from p_notes then raise exception 'Contact changed. Refresh and try again.'; end if;
 n:=jsonb_array_length(p_people);
 if n is null or n not between 2 and 4 then raise exception 'Choose two to four people';end if;
 for i in 0..n-1 loop
  f:=trim(p_people->i->>'first_name'); lastpart:=trim(p_people->i->>'last_name');
  if coalesce(f,'')='' or coalesce(lastpart,'')='' then raise exception 'Check each name';end if;
  select array_agg(id) into matches from public.contacts where organization_id=p_org and id<>p_id and lower(trim(concat_ws(' ',first_name,last_name)))=lower(f||' '||lastpart);
  if i=0 then
   if matches is not null then raise exception 'The first person already has a separate card. Review before splitting.';end if;
   target:=src.id;
   update public.contacts set first_name=f,last_name=lastpart,notes=p_remaining where organization_id=p_org and id=target;
  elsif matches is null then
   insert into public.contacts(organization_id,company_id,first_name,last_name,category)
    values(p_org,src.company_id,f,lastpart,src.category) returning id into target;
  else
   target:=matches[1];
   if cardinality(matches)<>1 or src.company_id is null or not exists(select 1 from public.contacts where organization_id=p_org and id=target and company_id=src.company_id)
    or (select kind from public.activities where organization_id=p_org and contact_id=target and kind in ('contact_deleted','contact_restored') order by created_at desc,id desc limit 1)='contact_deleted'
   then raise exception 'A possible duplicate needs review. No changes made.';end if;
  end if;
  if target=any(ids) then raise exception 'Duplicate name';end if;
  ids:=array_append(ids,target);
 end loop;
 for i in 1..n loop
  for j in i+1..n loop perform public.set_contact_link(p_org,ids[i],ids[j],true);end loop;
 end loop;
 return ids;
end $fn$;
revoke all on function public.split_contact_cards(uuid,uuid,text,jsonb,text,text) from public,anon;
grant execute on function public.split_contact_cards(uuid,uuid,text,jsonb,text,text) to authenticated;
notify pgrst,'reload schema';
commit;
