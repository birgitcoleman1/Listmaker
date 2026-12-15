import React,{useEffect,useState} from 'react';
import RichEmail,{EmailBody,SignatureContext} from './RichEmail.jsx';

export function SignatureProvider({db,org,children}){
 const [state,set]=useState({});
 useEffect(()=>{
  if(!org)return;
  let valid=true;
  async function load(){
   try{
    const {data,error}=await db.from('email_signatures').select('body,rich_body').eq('organization_id',org).maybeSingle();
    if(error)throw error;
    if(valid)set({org,record:data||{body:''}});
   }catch(e){
    if(valid)set({org,error:['PGRST205','42P01'].includes(e.code)?'Run the email signature SQL in Supabase, then refresh this page.':'Unable to load the signature. Refresh to try again.'});
   }
  }
  load();
  return ()=>{valid=false};
 },[db,org]);
 async function save(values){
  const {data,error}=await db.from('email_signatures').upsert({...values,organization_id:org},{onConflict:'organization_id'}).select('body,rich_body').single();
  if(error)throw error;
  set({org,record:data});
 }
 return <SignatureContext.Provider value={state.org===org?{...state,save}:{}}>{children}</SignatureContext.Provider>;
}

export function SignatureSettings(){
 const {record,save,error}=React.useContext(SignatureContext);
 const [busy,setBusy]=useState(false),[notice,status]=useState('');
 async function submit(e){
  e.preventDefault();
  const fields=new FormData(e.currentTarget);
  const body=fields.get('body');
  setBusy(true);status('');
  try{
   await save({body:body.trim()?body:'',rich_body:body.trim()?JSON.parse(fields.get('rich_body')):[]});
   status(body.trim()?'Signature saved.':'Signature cleared.');
  }catch{status('Could not save your signature. Check your workspace permissions.')}
  finally{setBusy(false)}
 }
 return <section className="panel signature-panel"><h3>Email signature</h3>
  <p>This signature is shared by the workspace. Turn on “Show signature” in each template that should include it. Clear the text and save to remove it.</p>
  {record?<form onSubmit={submit}><RichEmail record={record} signature/>
   <button disabled={busy}>{busy?'Saving…':'Save signature'}</button>
   {notice&&<p role="status">{notice}</p>}
  </form>:<p role="status">{error||'Loading signature…'}</p>}
 </section>;
}
