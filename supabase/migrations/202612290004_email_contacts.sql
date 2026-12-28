begin;
alter table public.mail_accounts add column if not exists sender_names boolean not null default true;
alter table public.email_messages add column if not exists sender_name text;
alter table public.email_messages add column if not exists forwarded_contact_id uuid references public.contacts(id) on delete set null;
create or replace function public.link_forwarded_message(p_org uuid,p_message uuid,p_contact uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 update public.email_messages m set forwarded_contact_id=p_contact
 from public.contacts c
 where m.id=p_message and m.organization_id=p_org and c.id=p_contact and c.organization_id=p_org
 and public.owns_mail_account(m.mail_account_id,p_org)
 and exists(select 1 from public.organization_members where organization_id=p_org and user_id=auth.uid() and role in ('owner','admin','member'))
 and nullif(trim(c.email),'') is not null and strpos(lower(m.body),lower(trim(c.email)))>0;
 if not found then raise exception 'Check original sender and mailbox access';end if;
end $$;
revoke all on function public.link_forwarded_message(uuid,uuid,uuid) from public,anon;
grant execute on function public.link_forwarded_message(uuid,uuid,uuid) to authenticated;
-- Run as the signed-in reader, preserving the existing private mailbox policies.
create or replace function public.contact_communication(p_org uuid,p_contact uuid,p_direction text default 'all',p_offset integer default 0)
returns setof public.email_messages language sql stable security invoker set search_path='' as $$
 with addresses as materialized (
  select lower(trim(a)) as address
  from public.contacts c cross join lateral unnest(array_prepend(c.email,c.additional_emails)) a
  where c.organization_id=p_org and nullif(trim(a),'') is not null
  group by lower(trim(a))
  having count(distinct c.id)=1 and bool_or(c.id=p_contact)
 )
 select m.* from public.email_messages m
 where m.organization_id=p_org and (p_direction='all' or m.direction=p_direction)
 and (m.forwarded_contact_id=p_contact or m.contact_id=p_contact or (m.mail_account_id is not null and
  exists(select 1 from unnest(string_to_array(case when m.direction='inbound' then m.sender_email else m.recipient_email end,',')) e
   join addresses a on lower(trim(e))=a.address)))
 order by m.message_at desc,m.id limit 200 offset greatest(0,p_offset)
$$;
revoke all on function public.contact_communication(uuid,uuid,text,integer) from public,anon;
grant execute on function public.contact_communication(uuid,uuid,text,integer) to authenticated;
notify pgrst,'reload schema';
commit;
