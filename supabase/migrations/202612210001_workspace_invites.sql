begin;
create table public.workspace_invites (
 id uuid primary key default gen_random_uuid(),
 org_id uuid not null references public.organizations(id) on delete cascade,
 email text not null,
 invite_role text not null check(invite_role in ('member','admin')),
 expires_at timestamptz not null default now()+interval '7 days',
 unique(org_id,email)
);
alter table public.workspace_invites enable row level security;
revoke all on public.workspace_invites from public,anon,authenticated;

create function public.manage_workspace_invites(p_org uuid,p_email text default null,p_role text default 'member',p_cancel uuid default null)
returns setof public.workspace_invites language plpgsql security definer set search_path='' as $$
declare target text:=lower(trim(p_email));
begin
 if not exists(select from public.organization_members where organization_id=p_org and user_id=auth.uid() and role in ('owner','admin'))
 then raise exception 'Only workspace owners and admins can manage invitations.'; end if;
 if p_cancel is not null then
  delete from public.workspace_invites where id=p_cancel and org_id=p_org;
 elsif target is not null then
  if length(target)>254 or target !~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' then raise exception 'Enter a valid email address.'; end if;
  if exists(select from auth.users u join public.organization_members m on m.user_id=u.id where m.organization_id=p_org and lower(u.email)=target)
  then raise exception 'This person already belongs to the workspace.'; end if;
  insert into public.workspace_invites(org_id,email,invite_role) values(p_org,target,p_role)
  on conflict(org_id,email) do update set id=excluded.id,invite_role=excluded.invite_role,expires_at=excluded.expires_at;
 end if;
 return query select * from public.workspace_invites where org_id=p_org and expires_at>now() order by expires_at desc;
end $$;

create function public.my_workspace_invites(p_accept uuid default null)
returns table(invite_id uuid,workspace text,access_level text,workspace_id uuid)
language plpgsql security definer set search_path='' as $$
declare target text; invitation public.workspace_invites%rowtype;
begin
 select lower(email) into target from auth.users where id=auth.uid() and email_confirmed_at is not null;
 if p_accept is not null then
  delete from public.workspace_invites where id=p_accept and email=target and expires_at>now() returning * into invitation;
  if not found then raise exception 'Invitation unavailable. Check your verified email or request another invitation.'; end if;
  if invitation.invite_role='admin' then
   insert into public.organization_members(organization_id,user_id,role) values(invitation.org_id,auth.uid(),'admin') on conflict do nothing;
  else
   insert into public.organization_members(organization_id,user_id,role) values(invitation.org_id,auth.uid(),'member') on conflict do nothing;
  end if;
 end if;
 return query select i.id,o.name::text,i.invite_role,i.org_id from public.workspace_invites i join public.organizations o on o.id=i.org_id where i.email=target and i.expires_at>now();
end $$;
revoke execute on function public.manage_workspace_invites(uuid,text,text,uuid), public.my_workspace_invites(uuid) from public,anon;
grant execute on function public.manage_workspace_invites(uuid,text,text,uuid), public.my_workspace_invites(uuid) to authenticated;
commit;
