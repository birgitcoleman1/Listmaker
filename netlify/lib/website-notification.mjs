import {data} from './shared.mjs';

const mailbox='birgit@birgitcoleman.com';
export function notificationMessage(row){
 const subject=row.subject.replace(/[\x00-\x1f\x7f]+/g,' ').trim();
 const message={
  From:mailbox,To:mailbox,MessageStream:'outbound',Tag:'website-contact',
  Subject:'Website inquiry'+(subject?' — '+subject:''),
  TextBody:[
   'New message from birgitcoleman.com','',
   'Name: '+row.name,'Email: '+row.email,
   'Organization: '+(row.organization||'Not provided'),
   'Subject: '+(row.subject||'Not provided'),'',
   row.message,'','Website inbox: https://birgitcoleman.com/admin/submissions'
  ].join('\n')
 };
 // Only one plain mailbox can enter the reply header.
 if(/^[a-z0-9._%+'-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(row.email))message.ReplyTo=row.email;
 return message;
}

export async function notifySubmission(db,nonce,send=fetch,token=process.env.POSTMARK_SERVER_TOKEN){
 // A replay of a saved form must neither send twice nor substitute new content.
 const row=await data(db.from('website_submissions').update({notification_status:'sending'})
  .eq('nonce',nonce).eq('notification_status','pending')
  .select('id,name,email,organization,subject,message').maybeSingle());
 if(!row)return;
 let status='failed',messageId=null;
 if(token){
  try{
   const response=await send('https://api.postmarkapp.com/email',{
    method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json','X-Postmark-Server-Token':token},
    body:JSON.stringify(notificationMessage(row)),signal:AbortSignal.timeout(7000)
   });
   const result=await response.json();
   if(response.ok&&result.ErrorCode===0&&result.MessageID){
    status='accepted';
    messageId=result.MessageID;
   }
  }catch{status='unknown'}
 }
 await data(db.from('website_submissions').update({notification_status:status,notification_message_id:messageId}).eq('id',row.id));
 return status;
}
