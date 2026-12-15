begin;
alter table public.website_submissions add column if not exists notification_status text check (notification_status in ('pending','sending','accepted','failed','unknown'));
alter table public.website_submissions alter column notification_status set default 'pending';
alter table public.website_submissions add column if not exists notification_message_id text;
notify pgrst,'reload schema';
commit;
