begin;
-- Block the retired uploader, including stale browser tabs. Preserve all receipts.
do $$ begin
 if to_regprocedure('public.import_contacts(uuid,uuid,text,text,text,jsonb)') is not null then
  revoke execute on function public.import_contacts(uuid,uuid,text,text,text,jsonb) from public, anon, authenticated;
 end if;
end $$;
create or replace function public.import_listcleaner(p_org uuid,p_rows jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 r jsonb; person uuid; firm uuid; ev uuid; label text; fingerprint_key text;
 imported int:=0; skipped int:=0; linked jsonb:='{}'; origin text; company_name text; address text; shared_address text;
begin
 if not exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and role in ('owner','admin','member'))
 then raise exception 'Workspace write access required'; end if;
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)>1000 then raise exception 'Choose up to 1000 records'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
 for r in select value from jsonb_array_elements(p_rows) loop
  if r->>'approved' is distinct from 'true' or coalesce(r->>'type','') not in ('Contact','Company','Event')
   or coalesce(r->>'id','')='' then raise exception 'Invalid approval'; end if;
  origin:=concat_ws(' · ',r->>'file',r->>'id');
  fingerprint_key:=md5(jsonb_build_array(r->>'file',r->>'id',r->'original')::text);
  select contact_id into person from public.cleaner_records where organization_id=p_org and fingerprint=fingerprint_key;
  if found then
   skipped:=skipped+1;
   if person is not null then linked:=linked||jsonb_build_object(r->>'id',person);end if;
   continue;
  end if;
  firm:=null;
  company_name:=nullif(trim(r->>'company'),'');
  if r->>'type'='Company' and company_name is null then raise exception 'Missing company';end if;
  if company_name is not null and r->>'type'<>'Event' then
   select id into firm from public.companies where organization_id=p_org and lower(trim(name))=lower(company_name) order by created_at,id limit 1;
   if firm is null then
    insert into public.companies(organization_id,name,notes) values(p_org,company_name,concat_ws(E'\n',origin,r->>'notes')) returning id into firm;
   end if;
  end if;
  if r->>'type'='Contact' then
   address:=nullif(lower(trim(r->>'email')),'');
   if coalesce(trim(r->>'first_name'),'')='' or address !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then raise exception 'Check name or email at %',origin; end if;
   if coalesce(r->>'link','')<>'' then
    person:=case when r->>'link' like 'crm:%' then substr(r->>'link',5)::uuid else (linked->>(r->>'link'))::uuid end;
    if not exists(select 1 from public.contacts where organization_id=p_org and id=person and quarantined_at is null)
      or (select kind from public.activities where organization_id=p_org and contact_id=person and kind in ('contact_deleted','contact_restored') order by created_at desc,id desc limit 1)='contact_deleted'
    then raise exception 'Invalid or unavailable match at %',origin; end if;
   else
    shared_address:=null;
    if address is not null and exists(select 1 from public.contacts where organization_id=p_org and (lower(trim(email))=address or exists(select 1 from unnest(additional_emails) a where lower(trim(a))=address)))
    then
     if r->'separate' is distinct from 'true'::jsonb and r->'automatic' is distinct from 'true'::jsonb then
      raise exception 'Email already exists. Link the match or choose Different person at %',origin;
     end if;
     shared_address:=address;
     address:=null;
    end if;
    insert into public.contacts(organization_id,company_id,first_name,last_name,email,additional_emails,phone,job_title,notes,source,location,partner_referrals,outreach_status,lead_status,scope_of_work,relationship_status)
    values(p_org,firm,trim(r->>'first_name'),r->>'last_name',address,array_remove(array[shared_address],null),r->>'phone',r->>'job_title',concat_ws(E'\n',r->>'notes',origin),r->>'source',r->>'location',r->>'relationship',r->>'status','imported',r->>'scope_of_work',r->>'relationship_status') returning id into person;
   end if;
   linked:=linked||jsonb_build_object(r->>'id',person);
   if nullif(r->>'history','') is not null or nullif(r->>'relationship','') is not null or nullif(r->>'link','') is not null then
    insert into public.activities(organization_id,contact_id,kind,description) values(p_org,person,'note',concat_ws(E'\n',origin,company_name,r->>'relationship',r->>'history',r->>'notes'));
   end if;
   if r->>'createTask'='true' and nullif(trim(r->>'task'),'') is not null then
    insert into public.tasks(organization_id,contact_id,title,notes) values(p_org,person,r->>'task',origin);
   end if;
  end if;
  if r->>'type'='Event' and coalesce(trim(r->>'events'), '')='' then raise exception 'Missing event';end if;
  if nullif(r->>'eventId','') is not null then
   select id into ev from public.events where organization_id=p_org and id=(r->>'eventId')::uuid;
   if ev is null then raise exception 'Recheck event at %',origin; end if;
   if person is not null then
    insert into public.contact_events(organization_id,contact_id,event_id,notes) values(p_org,person,ev,origin) on conflict do nothing;
   end if;
  else
  foreach label in array string_to_array(coalesce(r->>'events',''),';') loop
   label:=trim(label);
   continue when label='';
   select id into ev from public.events where organization_id=p_org and lower(trim(name))=lower(label) order by created_at,id limit 1;
   if ev is null then
    insert into public.events(organization_id,name,notes) values(p_org,label,case when r->>'type'='Event' then r->>'notes' else origin end) returning id into ev;
   end if;
   if person is not null then
    insert into public.contact_events(organization_id,contact_id,event_id,notes) values(p_org,person,ev,origin) on conflict do nothing;
   end if;
  end loop;
  end if;
  insert into public.cleaner_records(organization_id,fingerprint,source_data,contact_id,company_id) values(p_org,fingerprint_key,r,person,firm);
  imported:=imported+1;
 end loop;
 return jsonb_build_object('imported',imported,'skipped',skipped);
end $$;
revoke all on function public.import_listcleaner(uuid,jsonb) from public,anon;
grant execute on function public.import_listcleaner(uuid,jsonb) to authenticated;
commit;
