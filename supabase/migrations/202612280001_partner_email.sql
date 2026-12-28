begin;
alter table public.partners add column if not exists email text;
notify pgrst, 'reload schema';
commit;
