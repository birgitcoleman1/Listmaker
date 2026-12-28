import PostalMime from 'postal-mime'
import {messageContent,messageIdentity} from './mailbox.mjs'

// Preserve anchor targets as text only. Never request a URL in a message.
export function signatureText(parsed){
 if(!parsed.html)return messageContent(parsed)
 const html=String(parsed.html).replace(/<a\b[^>]*?\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))[^>]*>/gi,(_,a,b,c)=>{
  const url=(a||b||c||'').replace(/&amp;/gi,'&').trim()
  if(!/^(https?:\/\/|tel:|whatsapp:|mailto:)/i.test(url)||url.length>1000)return ' '
  return ' '+url+' '
 })
 return messageContent({html}).replace(/&#64;|&commat;/gi,'@').replace(/&#43;/gi,'+')
}
export async function readSignature(client,location,identity){
 const lock=await client.getMailboxLock(location.folder)
 try{
  if(String(client.mailbox.uidValidity)!==location.uid_validity)throw Error('Folder changed')
  const head=await client.fetchOne(location.uid,{envelope:true,size:true},{uid:true})
  if(!head||head.size>2*1024*1024)throw Error('Preview unavailable')
  const full=await client.fetchOne(location.uid,{source:true},{uid:true})
  const parsed=await PostalMime.parse(full.source)
  if(messageIdentity(head,parsed)!==identity&&!identity?.startsWith('sha256:'))throw Error('Message changed')
  return {sender_name:parsed.from?.name||head.envelope?.from?.[0]?.name,body:signatureText(parsed)}
 }finally{lock.release()}
}
