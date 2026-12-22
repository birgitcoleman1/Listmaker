begin;
create table public.relationships (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete cascade,
 contact_id uuid not null,
 kind text not null check(kind in ('lead','client','partnership','investor')),
 stage text check(stage in ('long_term','warm','hot','dormant')),
 stage_entered_at timestamptz not null default now(),
 long_months integer check(long_months between 1 and 120),
 warm_months integer check(warm_months between 1 and 120),
 created_at timestamptz not null default now(),
 unique(organization_id,contact_id,kind),
 foreign key(organization_id,contact_id) references public.contacts(organization_id,id) on delete cascade,
 check ((kind='lead' and stage is not null) or (kind<>'lead' and stage is null))
);
create table public.lead_stage_history (
 id uuid primary key default gen_random_uuid(),
 relationship_id uuid not null references public.relationships(id) on delete cascade,
 old_stage text, new_stage text not null, created_at timestamptz not null default now()
);
alter table public.relationships enable row level security;
alter table public.lead_stage_history enable row level security;
create policy relationship_read on public.relationships for select to authenticated using (exists(select 1 from public.organization_members m where m.organization_id=relationships.organization_id and m.user_id=auth.uid()));
create policy relationship_insert on public.relationships for insert to authenticated with check (exists(select 1 from public.organization_members m where m.organization_id=relationships.organization_id and m.user_id=auth.uid() and m.role in ('owner','admin','member')));
create policy relationship_update on public.relationships for update to authenticated using (exists(select 1 from public.organization_members m where m.organization_id=relationships.organization_id and m.user_id=auth.uid() and m.role in ('owner','admin','member'))) with check (exists(select 1 from public.organization_members m where m.organization_id=relationships.organization_id and m.user_id=auth.uid() and m.role in ('owner','admin','member')));
create policy history_read on public.lead_stage_history for select to authenticated using (exists(select 1 from public.relationships r where r.id=relationship_id));
grant select,insert on public.relationships to authenticated;
revoke update on public.relationships from authenticated;
grant update(stage,long_months,warm_months) on public.relationships to authenticated;
grant select on public.lead_stage_history to authenticated;
create function public.relationship_stage_clock() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='INSERT' then new.stage_entered_at=now();
 elsif new.stage is distinct from old.stage then new.stage_entered_at=now();
 end if;
 return new;
end $$;
create trigger relationship_clock before insert or update on public.relationships for each row execute function public.relationship_stage_clock();
create function public.record_relationship_stage() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.stage is null then return new; end if;
 if tg_op='INSERT' then
 insert into public.lead_stage_history(relationship_id,new_stage) values(new.id,new.stage);
 elsif new.stage is distinct from old.stage then
 insert into public.lead_stage_history(relationship_id,old_stage,new_stage) values(new.id,old.stage,new.stage);
 end if;
 return new;
end $$;
create trigger relationship_history after insert or update on public.relationships for each row execute function public.record_relationship_stage();
commit;