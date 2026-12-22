begin;
-- Replay only committed, still-linked contacts. Never remove import receipts.
create or replace function public.replay_cleaner_transfer(p_org uuid,p_batch text,p_file text,p_expected integer)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare payload jsonb; result jsonb; linked_count integer;
begin
 if not public.is_org_writer(p_org) then raise exception 'Workspace write access required'; end if;
 if p_expected is null or p_expected not between 1 and 1000 or coalesce(p_batch,'')='' then
   raise exception 'Choose a saved transfer of 1–1000 contacts';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(p_org::text,0));
 select jsonb_agg(r.source_data order by r.fingerprint),count(distinct c.id)
 into payload,linked_count
 from public.cleaner_records r
 left join public.contacts c on c.id=r.contact_id and c.organization_id=r.organization_id
   and c.quarantined_at is null and r.source_data->>'type'='Contact'
   and coalesce((select a.kind from public.activities a where a.organization_id=p_org and a.contact_id=c.id
   and a.kind in ('contact_deleted','contact_restored') order by a.created_at desc,a.id desc limit 1),'')<>'contact_deleted'
 where r.organization_id=p_org and r.source_data->>'parkingRelease'=p_batch and r.source_data->>'file'=p_file;
 if linked_count<>p_expected or jsonb_array_length(payload) is distinct from p_expected then
   raise exception 'The saved batch or its contacts changed. Refresh transfer history.';
 end if;
 if exists(select from jsonb_array_elements(payload) x where not exists(
   select from public.cleaner_records r where r.organization_id=p_org and r.source_data=x
   and r.fingerprint=md5(jsonb_build_array(x->>'file',x->>'id',x->'original')::text))) then
   raise exception 'Receipt mismatch. Transfer cancelled.';
 end if;
 result:=public.import_listcleaner(p_org,payload);
 if result is distinct from jsonb_build_object('imported',0,'skipped',p_expected) then
   raise exception 'Replay would change saved records. Transfer rolled back.';
 end if;
 return result;
end $$;
revoke all on function public.replay_cleaner_transfer(uuid,text,text,integer) from public,anon;
grant execute on function public.replay_cleaner_transfer(uuid,text,text,integer) to authenticated;
commit;
