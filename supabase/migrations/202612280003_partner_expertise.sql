begin;
create table public.partner_expertise (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete cascade,
 name text not null check (name=btrim(name) and length(name)>0),
 active boolean not null default true,
 unique(organization_id,name)
);
create unique index partner_expertise_names on public.partner_expertise(organization_id,lower(name));
alter table public.partner_expertise enable row level security;
revoke all on public.partner_expertise from public,anon,authenticated;
grant select,insert(organization_id,name),update(name,active) on public.partner_expertise to authenticated;
create policy expertise_read on public.partner_expertise for select to authenticated
 using(public.is_org_member(organization_id));
create policy expertise_admin on public.partner_expertise for all to authenticated
 using(exists(select 1 from public.organization_members m where m.organization_id=partner_expertise.organization_id
 and m.user_id=auth.uid() and m.role in ('admin','owner')));

-- Keep the existing expertise text compatible with partner displays and searches.
insert into public.partner_expertise(organization_id,name)
 select organization_id,min(btrim(expertise)) from public.partners
 where nullif(btrim(expertise),'') is not null group by organization_id,lower(btrim(expertise));
update public.partners set expertise=null where btrim(expertise)='';
update public.partners p set expertise=e.name from public.partner_expertise e
 where e.organization_id=p.organization_id and lower(e.name)=lower(btrim(p.expertise)) and p.expertise<>e.name;
alter table public.partners add constraint partners_expertise_option
 foreign key(organization_id,expertise) references public.partner_expertise(organization_id,name) on update cascade;
create function public.validate_partner_expertise() returns trigger language plpgsql set search_path='' as $$
begin
 if new.expertise is null then return new; end if;
 if tg_op='UPDATE' and new.organization_id=old.organization_id and new.expertise=old.expertise then return new; end if;
 if not exists(select from public.partner_expertise where organization_id=new.organization_id and name=new.expertise and active)
 then raise exception 'Choose an active expertise option.'; end if;
 return new;
end $$;
create trigger partner_expertise_choice before insert or update of expertise on public.partners
 for each row execute function public.validate_partner_expertise();
notify pgrst,'reload schema';
commit;
