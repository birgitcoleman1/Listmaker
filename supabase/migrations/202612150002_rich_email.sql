begin;
alter table public.email_templates add column if not exists rich_body jsonb;
alter table public.email_messages add column if not exists rich_body jsonb;
notify pgrst,'reload schema';
commit;
