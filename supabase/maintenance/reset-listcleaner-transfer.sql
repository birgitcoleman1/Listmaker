-- Optional maintenance only. Run the entire script. Empty code = read-only preview of CRM data.
-- Before applying, back up the database. Paste exactly one reset_code below and rerun.
-- This never clears browser drafts. It keeps companies and events for matching on reimport.
begin;
set local lock_timeout='5s';
set local search_path=pg_catalog,pg_temp;
create temporary table settings on commit drop as
select ''::text as apply_code, 'BeyondSpirits'::text as workspace, 404::int as expected;

do $locks$
begin
 if exists(select from settings where apply_code<>'') then
  lock table public.cleaner_records,public.contacts,public.activities,public.contact_events in share row exclusive mode;
 end if;
end $locks$;

create temporary table receipts on commit drop as
select o.name workspace,r.organization_id org,r.fingerprint,r.source_data->>'file' filename,
 r.source_data->>'parkingRelease' batch,r.created_at stamp,r.xmin::text tx,
 r.contact_id person,r.source_data d,concat_ws(' · ',r.source_data->>'file',r.source_data->>'id') origin
from public.cleaner_records r join public.organizations o on o.id=r.organization_id
where o.name=(select workspace from settings) and nullif(r.source_data->>'parkingRelease','') is not null;

create temporary table batches on commit drop as
select org,batch,filename,md5(jsonb_build_array(org,batch,filename,min(stamp),array_agg(fingerprint order by fingerprint))::text) code
from receipts group by 1,2,3;

create temporary table picked on commit drop as
select r.*,b.code from receipts r join batches b using(org,batch,filename)
cross join settings s where s.apply_code='' or s.apply_code=b.code;

-- Same transaction, no edits or links to pre-existing contacts, no other receipts.
create temporary table eligible on commit drop as
select p.* from picked p join public.contacts c on c.organization_id=p.org and c.id=p.person
where p.d->>'type'='Contact' and coalesce(p.d->>'link','')=''
 and c.xmin::text=p.tx and c.created_at=p.stamp and c.lead_status='imported' and c.quarantined_at is null
 and not exists(select from public.cleaner_records x where x.contact_id=p.person and x.fingerprint<>p.fingerprint)
 and not exists(select from public.activities x where x.contact_id=p.person and
   (x.xmin::text<>p.tx or x.kind is distinct from 'note' or not starts_with(coalesce(x.description,''),p.origin||E'\n')))
 and not exists(select from public.contact_events x where x.contact_id=p.person and
   (x.xmin::text<>p.tx or x.notes is distinct from p.origin));

-- Block later CRM work, including references whose columns are named a/b rather than contact_id.
do $protect$
declare ref record;
begin
 for ref in
  select distinct c.oid::regclass rel,a.attname col
  from pg_class c join pg_attribute a on a.attrelid=c.oid
  where c.relnamespace='public'::regnamespace and c.relkind in ('r','p') and not a.attisdropped
  and c.relname not in ('cleaner_records','activities','contact_events')
  and (a.attname='contact_id' or exists(
   select from pg_constraint fk cross join lateral unnest(fk.conkey,fk.confkey) k(src,dest)
   join pg_attribute target on target.attrelid=fk.confrelid and target.attnum=k.dest
   where fk.contype='f' and fk.conrelid=c.oid and fk.confrelid='public.contacts'::regclass
    and k.src=a.attnum and target.attname='id'))
 loop
  if exists(select from settings where apply_code<>'') then
   execute format('lock table %s in share row exclusive mode',ref.rel);
  end if;
  execute format('delete from eligible e where exists(select from %s x where x.%I::text=e.person::text)',ref.rel,ref.col);
 end loop;
end $protect$;

drop table if exists pg_temp.listcleaner_reset_summary;
create temporary table listcleaner_reset_summary on commit preserve rows as
select 'PREVIEW ONLY'::text mode,p.workspace,p.org,p.filename,p.batch,min(p.stamp) imported_at,
 count(*) saved_rows,count(distinct e.person) eligible_contacts,count(*)-count(e.person) protected_rows,
 p.code reset_code,null::uuid archive_id
from picked p left join eligible e using(org,fingerprint)
group by p.workspace,p.org,p.filename,p.batch,p.code;

do $apply$
declare backup_id uuid:=gen_random_uuid(); t text; n integer; expected_count int;
begin
 select expected into expected_count from settings where apply_code<>'';
 if not found then return; end if;
 if (select count(*) from listcleaner_reset_summary)<>1 or not exists(
  select from listcleaner_reset_summary where saved_rows=expected_count and eligible_contacts=expected_count and protected_rows=0)
 then raise exception 'Unknown, changed or protected batch. No reset performed. Preview again.'; end if;
 create schema if not exists listcleaner_recovery;
 revoke all on schema listcleaner_recovery from public,anon,authenticated;
 create table if not exists listcleaner_recovery.deleted_rows(
   run_id uuid,removed_at timestamptz default now(),entity text,raw jsonb);
 revoke all on listcleaner_recovery.deleted_rows from public,anon,authenticated;
 foreach t in array array['contact_events','activities','cleaner_records','contacts'] loop
  execute format('with removed as (delete from public.%I x using eligible e
    where x.organization_id=e.org and x.%I=e.person returning x.*)
    insert into listcleaner_recovery.deleted_rows(run_id,entity,raw) select $1,$2,to_jsonb(r) from removed r',
    t,case when t='contacts' then 'id' else 'contact_id' end) using backup_id,t;
  get diagnostics n=row_count;
  if t in ('cleaner_records','contacts') and n<>expected_count then raise exception 'Unexpected count. Reset rolled back.'; end if;
 end loop;
 update listcleaner_reset_summary set mode='RESET APPLIED',archive_id=backup_id;
end $apply$;
commit;
select * from pg_temp.listcleaner_reset_summary order by imported_at desc;
