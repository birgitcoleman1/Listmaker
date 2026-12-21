-- Run the WHOLE file in Supabase SQL Editor. Default = PREVIEW ONLY.
-- Review workspace, filename, UTC date and counts below. A trial flag did not exist.
-- To apply, put ONLY chosen trial codes inside the array on the next settings line
-- e.g. array['code1','code2']::text[] and run the whole file again.
-- Take a database backup first. The script also archives the removed rows.
begin;
set local lock_timeout='5s';
set local search_path=pg_catalog,pg_temp;
create temporary table selection on commit drop as
select unnest(array[]::text[]) as trial_code; -- SETTINGS: empty means preview

-- Only trial-era sources. Never include an explicit parking lot release.
create temporary table receipts on commit drop as
select organization_id org, 'ListCleaner' method, source_data->>'file' filename,
 created_at stamp, xmin::text tx, fingerprint receipt, contact_id person,
 company_id firm, source_data d, concat_ws(' · ',source_data->>'file',source_data->>'id') origin
from public.cleaner_records where not(source_data ? 'parkingRelease')
union all
select organization_id, case when source_sheet='Clean contacts' then 'AI' else 'Regular import' end,
 source_cells->>'filename', imported_at, (select c.xmin::text from public.contacts c where c.id=ir.contact_id and c.organization_id=ir.organization_id), id::text, contact_id,company_id,
 source_cells->'mapped',null
from public.import_records ir
where mapping_status='success' and source_cells ? 'mapped' and contact_id is not null;

create temporary table batches on commit drop as
select org,method,filename,(stamp at time zone 'UTC')::date day_utc,
 md5(jsonb_build_array(org,method,filename,array_agg(receipt order by receipt))::text) code
from receipts group by 1,2,3,4;
do $check$
begin
 if exists(select from selection s where not exists(select from batches b where b.code=s.trial_code))
 then raise exception 'Unknown or changed batch. Preview again with an empty array.'; end if;
 if exists(select from selection) then
  lock table public.cleaner_records,public.import_records,public.contacts,public.companies,
   public.events,public.activities,public.contact_events,public.tasks,public.deals in share row exclusive mode;
 end if;
end $check$;
create temporary table picked on commit drop as
select r.*,b.code from receipts r join batches b using(org,method,filename)
where (r.stamp at time zone 'UTC')::date=b.day_utc
and (not exists(select from selection) or b.code in (select trial_code from selection));

-- Records created in the same transaction as the receipt. A subsequent edit
-- changes xmin for ListCleaner. Regular import used a subtransaction, so
-- additionally compare every original mapped field and refuse later edits.
create temporary table eligible on commit drop as
select p.* from picked p join public.contacts c on c.organization_id=p.org and c.id=p.person
where c.created_at=p.stamp and c.xmin::text=p.tx and c.lead_status='imported'
 and c.quarantined_at is null and c.category is null
 and coalesce(p.d->>'link','')='' and c.company_id is not distinct from p.firm
 and c.first_name=trim(p.d->>'first_name')
 and (p.method='ListCleaner' or (
    coalesce(c.last_name,'')=coalesce(p.d->>'last_name','')
    and coalesce(c.email,'')=lower(trim(coalesce(p.d->>'email','')))
    and coalesce(c.phone,'')=coalesce(p.d->>'phone','')
    and coalesce(c.job_title,'')=coalesce(p.d->>'job_title','')
    and coalesce(c.notes,'')=coalesce(p.d->>'notes','')
    and coalesce(c.source,'')=coalesce(p.d->>'source','')
    and coalesce(c.location,'')=coalesce(p.d->>'location','')
    and coalesce(c.outreach_status,'')=coalesce(p.d->>'outreach_status','')
    and coalesce(c.relationship_status,'')=coalesce(p.d->>'relationship_status','')
    and coalesce(c.partner_referrals,'')=coalesce(p.d->>'partner_referrals','')
    and coalesce(c.scope_of_work,'')=coalesce(p.d->>'scope_of_work','')
    and cardinality(c.additional_emails)=0
    and coalesce((to_jsonb(c)->>'updated_at')::timestamptz,c.created_at)=c.created_at))
 and (p.method<>'ListCleaner' or c.notes=concat_ws(E'\n',p.d->>'notes',p.origin))
 and not exists(select from public.cleaner_records x where x.contact_id=c.id and x.fingerprint<>p.receipt)
 and not exists(select from public.import_records x where x.contact_id=c.id and x.id::text<>p.receipt)
 and not exists(select from public.activities x where x.contact_id=c.id and
   (p.origin is null or x.xmin::text<>p.tx or x.kind<>'note' or not starts_with(coalesce(x.description,''),p.origin||E'\n')))
 and not exists(select from public.contact_events x where x.contact_id=c.id and
   (x.xmin::text<>p.tx or x.notes is distinct from p.origin or p.origin is null))
 and not exists(select from public.tasks x where x.contact_id=c.id and
   (x.xmin::text<>p.tx or x.notes is distinct from p.origin or p.origin is null))
 and not exists(select from public.deals x where x.contact_id=c.id and
   (x.xmin::text<>p.tx or x.notes is distinct from p.origin or p.origin is null));

-- Keep anyone with other CRM history, including mail, workflows or custom links.
do $protect$
declare t record;
begin
 for t in select c.oid::regclass rel from pg_class c join pg_attribute a on a.attrelid=c.oid
  where c.relnamespace='public'::regnamespace and c.relkind in ('r','p')
  and a.attname='contact_id' and not a.attisdropped
  and c.relname not in ('cleaner_records','import_records','activities','contact_events','tasks','deals')
 loop
  execute format('delete from eligible e where exists(select from %s x where x.contact_id::text=e.person::text)',t.rel);
 end loop;
end $protect$;

create temporary table removal on commit drop as
select * from eligible union all
select * from picked where person is null and method='ListCleaner' and d->>'type' in ('Event','Company');

-- Preview and apply both exclude companies and events with surviving references.
create temporary table firms on commit drop as
select distinct f.id from public.companies f join removal r on f.id=r.firm and f.organization_id=r.org
 where f.created_at=r.stamp and f.xmin::text=r.tx and f.name=trim(r.d->>'company')
 and (r.method<>'ListCleaner' or f.notes=concat_ws(E'\n',r.origin,r.d->>'notes'))
 and not exists(select from public.contacts c where c.company_id=f.id and not exists(select from eligible e where e.person=c.id))
 and not exists(select from public.cleaner_records x where x.company_id=f.id and not exists(select from removal m where m.receipt=x.fingerprint and m.org=x.organization_id))
 and not exists(select from public.import_records x where x.company_id=f.id and not exists(select from removal m where m.receipt=x.id::text))
 and not exists(select from public.deals x where x.company_id=f.id and not exists(select from eligible e where e.person=x.contact_id));
create temporary table shows on commit drop as
select distinct v.id from public.events v join removal r on v.organization_id=r.org
 and v.created_at=r.stamp and v.xmin::text=r.tx and r.method='ListCleaner'
 and v.notes=case when r.d->>'type'='Event' then r.d->>'notes' else r.origin end
 and exists(select from unnest(string_to_array(r.d->>'events',';')) n where trim(n)=v.name)
 where not exists(select from public.contact_events x where x.event_id=v.id and not exists(select from eligible e where e.person=x.contact_id))
 and not exists(select from public.cleaner_records x where x.organization_id=v.organization_id
 and not exists(select from removal m where m.org=x.organization_id and m.receipt=x.fingerprint)
 and exists(select from unnest(string_to_array(x.source_data->>'events',';')) n where lower(trim(n))=lower(v.name)));
do $protect$
declare t record;
begin
 for t in select c.oid::regclass rel,a.attname col from pg_class c join pg_attribute a on a.attrelid=c.oid
  where c.relnamespace='public'::regnamespace and c.relkind in ('r','p') and not a.attisdropped
  and ((a.attname='company_id' and c.relname not in ('contacts','cleaner_records','import_records','deals'))
  or (a.attname='event_id' and c.relname<>'contact_events'))
 loop
  execute format('delete from %I e where exists(select from %s x where x.%I::text=e.id::text)',
   case when t.col='company_id' then 'firms' else 'shows' end,t.rel,t.col);
 end loop;
end $protect$;

create temporary table audit_counts(entity text,affected bigint) on commit drop;
do $apply$
declare t record; n bigint; run_id uuid:=gen_random_uuid(); apply_changes boolean:=exists(select from selection);
begin
 if apply_changes then
  create schema if not exists listcleaner_recovery;
  revoke all on schema listcleaner_recovery from public,anon,authenticated;
  create table if not exists listcleaner_recovery.deleted_rows(
   run_id uuid,removed_at timestamptz default now(),entity text,raw jsonb);
  revoke all on listcleaner_recovery.deleted_rows from public,anon,authenticated;
 end if;
 for t in select * from (values
  ('activities','x.contact_id in (select person from eligible)'),
  ('contact_events','x.contact_id in (select person from eligible)'),
  ('tasks','x.contact_id in (select person from eligible)'),
  ('deals','x.contact_id in (select person from eligible)'),
  ('import_records','x.id::text in (select receipt from removal where method<>''ListCleaner'')'),
  ('cleaner_records','(x.organization_id,x.fingerprint) in (select org,receipt from removal where method=''ListCleaner'')'),
  ('contacts','x.id in (select person from eligible)'),
  ('companies','x.id in (select id from firms)'),
  ('events','x.id in (select id from shows)')
 ) as targets(entity,condition)
 loop
  if apply_changes then
   execute format('with removed as (delete from public.%I x where %s returning x.*)
     insert into listcleaner_recovery.deleted_rows(run_id,entity,raw) select $1,$2,to_jsonb(r) from removed r',t.entity,t.condition)
     using run_id,t.entity;
   get diagnostics n=row_count;
  else
   execute format('select count(*) from public.%I x where %s',t.entity,t.condition) into n;
  end if;
  insert into audit_counts values(t.entity,n);
 end loop;
end $apply$;
drop table if exists pg_temp.trial_preview;
create temporary table trial_preview on commit preserve rows as
select case when exists(select from selection) then 'APPLIED' else 'PREVIEW ONLY' end mode,
 o.name workspace,p.org workspace_id,p.method,p.filename,(p.stamp at time zone 'UTC')::date day_utc,
 count(*) source_records,count(m.person) contacts_to_remove,count(*)-count(m.receipt) protected_records,
 p.code trial_code,(select jsonb_object_agg(entity,affected) from audit_counts) totals_for_all_selected_batches
 from picked p join public.organizations o on o.id=p.org left join removal m on m.org=p.org and m.receipt=p.receipt
 group by o.name,p.org,p.method,p.filename,day_utc,p.code order by workspace,day_utc,filename;
commit;
select * from pg_temp.trial_preview;
