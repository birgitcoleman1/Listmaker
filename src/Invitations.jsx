import React,{useEffect,useState} from 'react';

export default function Invitations({db,org,name,onJoin}) {
 const [rows,setRows]=useState([]),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 const manage=Boolean(org);
 async function update(args={},join) {
  setBusy(true);
  setError('');
  try {
   const {data,error}=await (manage?db.rpc('manage_workspace_invites',{p_org:org,...args}):db.rpc('my_workspace_invites',args));
   if(error) throw error;
   setRows(data||[]);
   if(join) await onJoin(join);
  } catch(e) {
   if(manage||join||e.code!=='PGRST202') setError(e.message);
  } finally {setBusy(false)}
 }
 useEffect(()=>{update()},[]);
 if(!manage&&!rows.length&&!error)return null;
 return <section className="panel">
  <h3>{manage?'Invite someone to '+name:'Workspace invitations'}</h3>
  {error&&<p role="alert">{error}</p>}
  {manage&&<>
   <p>Create an invitation, then open the email draft and send it. The recipient has seven days to sign in with the invited address. Admins can invite others.</p>
   <form onSubmit={e=>{e.preventDefault();const f=new window.FormData(e.currentTarget);update({p_email:f.get('email'),p_role:f.get('role')})}}>
    <label>Email<input type="email" required name="email" maxLength={254}/></label>
    <label>Workspace role<select name="role"><option value="member">Member</option><option value="admin">Admin</option></select></label>
    <button disabled={busy}>Create invitation</button>
   </form>
   <h4>Pending invitations</h4>
   {!busy&&!rows.length&&!error&&<p>No pending invitations.</p>}
  </>}
  {rows.map(i=>manage?<div className="row" key={i.id}>
   <span style={{overflowWrap:'anywhere'}}>{i.email} · {i.invite_role} · expires {new Date(i.expires_at).toLocaleDateString()}</span>
   <a href={'mailto:'+encodeURIComponent(i.email)+'?subject='+encodeURIComponent('Join '+name+' on Listmaker')+'&body='+encodeURIComponent('You are invited to '+name+' as '+i.invite_role+'. Sign in or create an account with '+i.email+' at '+window.location.origin+'/lm and confirm your email. Select Join workspace before '+new Date(i.expires_at).toLocaleString()+'.')}>Open email draft</a>
   <button className="secondary" disabled={busy} onClick={()=>update({p_cancel:i.id})}>Revoke</button>
  </div>:<div className="row" key={i.invite_id}><strong>{i.workspace} · {i.access_level}</strong><button disabled={busy} onClick={()=>update({p_accept:i.invite_id},i.workspace_id)}>Join workspace</button></div>)}
 </section>
}
