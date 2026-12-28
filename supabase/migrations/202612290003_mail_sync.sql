begin;
alter table public.mail_accounts add column if not exists auto_sync boolean not null default false;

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
 and (m.contact_id=p_contact or (m.mail_account_id is not null and
  exists(select 1 from unnest(string_to_array(case when m.direction='inbound' then m.sender_email else m.recipient_email end,',')) e
   join addresses a on lower(trim(e))=a.address)))
 order by m.message_at desc,m.id limit 200 offset greatest(0,p_offset)
$$;
revoke all on function public.contact_communication(uuid,uuid,text,integer) from public,anon;
grant execute on function public.contact_communication(uuid,uuid,text,integer) to authenticated;
notify pgrst,'reload schema';
commit;
