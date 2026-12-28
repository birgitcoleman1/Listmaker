begin;
create table public.partner_industry (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete cascade,
 name text not null check (name=btrim(name) and length(name)>0),
 active boolean not null default true,
 unique(organization_id,name)
);
create unique index partner_industry_names on public.partner_industry(organization_id,lower(name));
alter table public.partner_industry enable row level security;
revoke all on public.partner_industry from public,anon,authenticated;
grant select,insert(organization_id,name),update(name,active) on public.partner_industry to authenticated;
create policy industry_read on public.partner_industry for select to authenticated
 using(public.is_org_member(organization_id));
create policy industry_admin on public.partner_industry for all to authenticated
 using(exists(select 1 from public.organization_members m where m.organization_id=partner_industry.organization_id
 and m.user_id=auth.uid() and m.role in ('admin','owner')));

-- Keep the existing industry text compatible with partner displays and searches.
insert into public.partner_industry(organization_id,name)
 select organization_id,min(btrim(industry)) from public.partners
 where nullif(btrim(industry),'') is not null group by organization_id,lower(btrim(industry));
update public.partners set industry=null where btrim(industry)='';
update public.partners p set industry=e.name from public.partner_industry e
 where e.organization_id=p.organization_id and lower(e.name)=lower(btrim(p.industry)) and p.industry<>e.name;
alter table public.partners add constraint partners_industry_option
 foreign key(organization_id,industry) references public.partner_industry(organization_id,name) on update cascade;
create function public.validate_partner_industry() returns trigger language plpgsql set search_path='' as $$
begin
 if new.industry is null then return new; end if;
 if tg_op='UPDATE' and new.organization_id=old.organization_id and new.industry=old.industry then return new; end if;
 if not exists(select from public.partner_industry where organization_id=new.organization_id and name=new.industry and active)
 then raise exception 'Choose an active industry option.'; end if;
 return new;
end $$;
create trigger partner_industry_choice before insert or update of industry on public.partners
 for each row execute function public.validate_partner_industry();
notify pgrst,'reload schema';
commit;
