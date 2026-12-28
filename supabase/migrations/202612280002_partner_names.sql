begin;
alter table public.partners
  add column if not exists first_name text,
  add column if not exists last_name text;

update public.partners set last_name = name where last_name is null;

create or replace function public.partner_display_name()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.last_name is null then
    new.last_name := new.name;
  end if;
  new.name := concat_ws(' ', nullif(btrim(new.first_name), ''), new.last_name);
  return new;
end $$;

drop trigger if exists partner_display_name on public.partners;
create trigger partner_display_name before insert or update of first_name,last_name
on public.partners for each row execute function public.partner_display_name();
notify pgrst, 'reload schema';
commit;
