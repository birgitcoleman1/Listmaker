begin;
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
  f:=trim(p_people->i->>'first_name'); lastpart:=nullif(trim(p_people->i->>'last_name'),'');
  if coalesce(f,'')='' then raise exception 'Check each name';end if;
  select array_agg(id) into matches from public.contacts where organization_id=p_org and id<>p_id and lower(trim(concat_ws(' ',first_name,last_name)))=lower(concat_ws(' ',f,lastpart));
  if lastpart is null and (matches is not null or exists(select 1 from public.contacts where organization_id=p_org and id<>p_id and company_id is not distinct from src.company_id and lower(split_part(trim(first_name),' ',1))=lower(f))) then
   raise exception 'A card with this first name already exists. Enter a surname to distinguish them.';
  end if;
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
