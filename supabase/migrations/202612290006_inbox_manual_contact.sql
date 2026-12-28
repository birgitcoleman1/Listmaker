begin;
create or replace function public.save_inbox_contact(p_org uuid,p_message uuid,p_values jsonb,p_forwarded boolean)
returns uuid language plpgsql security definer set search_path='' as $$
declare
 person uuid;
 firm uuid;
 ev uuid:=nullif(p_values->>'event_id','')::uuid;
 address text:=lower(trim(p_values->>'email'));
 business text:=nullif(trim(p_values->>'company'),'');
 code text:=p_values->>'category';
 msg public.email_messages;
begin
 if not exists(select from public.organization_members where organization_id=p_org and user_id=auth.uid() and role in ('owner','admin','member')) then
  raise exception 'Workspace write access required';
 end if;
 select * into msg from public.email_messages m where m.organization_id=p_org and m.id=p_message
 and public.owns_mail_account(m.mail_account_id,p_org) for update;
 if not found then raise exception 'Reopen the original email in its workspace.';end if;
 if nullif(trim(p_values->>'first_name'),'') is null or address is null or address !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
  raise exception 'Enter a first name and a valid email.';
 end if;
 if code is null or code not in ('A','B','C') then raise exception 'Select a lead stage.';end if;
 if ev is not null and not exists(select from public.events where organization_id=p_org and id=ev) then raise exception 'Select a workspace event.';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
 if exists(select from public.contacts c where c.organization_id=p_org and
  (lower(trim(c.email))=address or exists(select from unnest(c.additional_emails) a where lower(trim(a))=address))) then
  raise exception 'Email already exists. Check All contacts, Deleted contacts and Lost & Found.';
 end if;
 if business is not null then
  select id into firm from public.companies where organization_id=p_org and lower(trim(name))=lower(business) order by created_at limit 1;
  if firm is null then insert into public.companies(organization_id,name) values(p_org,business) returning id into firm;end if;
 end if;
 insert into public.contacts(organization_id,first_name,last_name,email,phone,job_title,company_id,category,notes,source)
 values(p_org,trim(p_values->>'first_name'),nullif(trim(p_values->>'last_name'),''),address,nullif(trim(p_values->>'phone'),''),
 nullif(trim(p_values->>'job_title'),''),firm,code,nullif(trim(p_values->>'notes'),''),'Inbox') returning id into person;
 if ev is not null then
  insert into public.contact_events(organization_id,contact_id,event_id) values(p_org,person,ev);
 end if;
 perform public.save_tree_card(p_org,jsonb_build_object('contact_id',person,'pipeline','Leads','lane',
 case code when 'A' then 'hot' when 'B' then 'warm' else 'long_term' end,'clock','pause'));
 if p_forwarded and strpos(lower(msg.body),address)>0 then
  update public.email_messages set forwarded_contact_id=person where id=p_message and organization_id=p_org;
 elsif lower(trim(msg.sender_email))=address and msg.contact_id is null then
  update public.email_messages set contact_id=person where id=p_message and organization_id=p_org;
 end if;
 -- The normal insert trigger intentionally marks every new record imported.
 -- Only an explicit manual Inbox save approves this one newly inserted row.
 update public.contacts set lead_status='cleaned' where organization_id=p_org and id=person;
 if not exists(select from public.contacts where organization_id=p_org and id=person and lead_status='cleaned' and quarantined_at is null) then
  raise exception 'Contact approval failed. Nothing was saved.';
 end if;
 return person;
end $$;
revoke all on function public.save_inbox_contact(uuid,uuid,jsonb,boolean) from public,anon;
grant execute on function public.save_inbox_contact(uuid,uuid,jsonb,boolean) to authenticated;
notify pgrst,'reload schema';
commit;
