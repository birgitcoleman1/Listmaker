import LeadSearch from './LeadSearch.jsx';
import BatchReview,{Replay} from './BatchReview.jsx';
import React,{useEffect,useState} from 'react';
import {groupTransfers} from './transfer-history.js';

export default function TransferHistory({db,org,contacts,companies,onNavigate,onSaved,parked,openParked,locked}) {
  const [receipts,set]=useState([]),[loading,wait]=useState(true),[version,refetch]=useState(0), [error,fail]=useState('');
  useEffect(()=>{
    let cancelled=false;wait(true);
    async function load(){
      const rows=[];
      while(!cancelled){
        const {data,error}=await db.from('cleaner_records')
          .select('fingerprint,created_at,contact_id,file:source_data->>file,batch:source_data->>parkingRelease,type:source_data->>type,sheet:source_data->>sheet,row:source_data->>row,first_name:source_data->>first_name,last_name:source_data->>last_name,email:source_data->>email,phone:source_data->>phone,history:source_data->>history,company:source_data->>company,status:source_data->>status,relationship:source_data->>relationship')
          .eq('organization_id',org).order('created_at',{ascending:false})
          .order('fingerprint').range(rows.length,rows.length+499);
        if(error)throw error;
        if(!data.length)break;
        rows.push(...data);
      }
      if(!cancelled){fail('');set(rows)}
    }
    load().catch(e=>{if(!cancelled)fail(e.message)}).finally(()=>{if(!cancelled)wait(false)});
    return ()=>{cancelled=true};
  },[db,org,contacts,version]);
  const batches=React.useMemo(()=>groupTransfers(receipts),[receipts]);
  const people=new Map(contacts.map(c=>[c.id,c]));
  return <><LeadSearch {...{db,org,contacts,companies,receipts,parked,openParked,locked,onNavigate,loading}} refresh={()=>{refetch(x=>x+1);onSaved?.().catch(e=>fail(e.message))}}/>
  {error&&<p role="alert">Transfer history unavailable. {error}</p>}
  {!!batches.length&&<section className="panel"><h3>ListCleaner transfer history</h3>
    <p>Transferred contacts leave the parking lot. They appear in Contacts and can be classified as Leads after review. Counts cover saved workbook rows. Email updates and Lost &amp; Found are tracked separately.</p>
    {batches.map(b=><Batch key={b.key} {...{b,people,onNavigate,db,org,onSaved}}/>)}
  </section>}</>;
}

function Batch({b,people,onNavigate,db,org,onSaved}){
  const [query,search]=useState(''),[limit,show]=useState(25);
  const [open,expand]=useState(null);
 const available=[...b.contacts].map(id=>people.get(id)).filter(Boolean);
  const matches=available.filter(c=>[c.first_name,c.last_name,c.email].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const missing=b.missing+b.contacts.size-available.length;
  return <details>
    <summary>{new Date(b.date).toLocaleString()} · {b.total} saved rows · {b.contacts.size} distinct contacts</summary>
    <p style={{overflowWrap:'anywhere'}}>{b.file || 'Workbook'} · {b.companies} company rows · {b.events} event rows</p>
    {missing>0&&<p>{missing} unavailable in the current contact list.</p>}
    <button onClick={()=>expand(!open)}>{open?'Hide classifications':'Review classifications in bulk'}</button>
    <div hidden={!open}>{open!==null&&<BatchReview {...{db,org,b,available,onSaved}}/>}</div>
    {b.batch&&b.file&&!missing&&b.total===available.length&&b.total<=1000&&<Replay {...{db,org,b}}/>}
    <label>Find a transferred contact<input type="search" value={query} onChange={e=>{search(e.target.value);show(25)}}/></label>
    <p>{matches.length} matching contacts</p>
    {matches.slice(0,limit).map(c=><p key={c.id}><button type="button" className="secondary" onClick={()=>onNavigate('Contacts',c.id)}>{[c.first_name,c.last_name,c.email].filter(Boolean).join(' ')||'Open contact'}</button></p>)}
    {matches.length>limit&&<button onClick={()=>show(limit+25)}>Show more contacts</button>}
  </details>;
}
