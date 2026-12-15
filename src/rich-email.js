import {renderTemplate} from './lib.js';

export function safeLink(value){
 if(typeof value!=='string'||/[\x00-\x20]/.test(value))return '';
 try{
  const url=new URL(value);
  if(['https:','http:'].includes(url.protocol)&&!url.username&&!url.password)return url.href;
  if(url.protocol==='mailto:'&&/^mailto:[^?@]+@[^?@]+$/i.test(value))return url.href;
 }catch{}
 return '';
}
export function parts(record){
 const rich=record.rich_body;
 if(!Array.isArray(rich)||!rich.every(p=>typeof p?.text==='string')||
    rich.map(p=>p.text).join('')!==record.body)return [{text:record.body||''}];
 return rich.map(p=>({text:p.text,bold:p.bold===true,italic:p.italic===true,href:safeLink(p.href)}));
}
const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
export function renderEmail(template,contact,signature){
 const spans=parts(template);
 // Resolve tokens across style boundaries, using the style at the opening braces.
 let offset=0,skip=0;
 const tokens=Array.from((template.body||'').matchAll(/{{\s*(first_name|last_name)\s*}}/g));
 let cursor=0;
 const rich=spans.map(p=>{
  const start=offset;offset+=p.text.length;
  let text='',pos=Math.max(start,skip);
  while(cursor<tokens.length&&tokens[cursor].index<offset){
   const match=tokens[cursor++];
   text+=p.text.slice(pos-start,match.index-start)+renderTemplate(match[0],contact);
   pos=skip=match.index+match[0].length;
  }
  return {...p,text:text+p.text.slice(pos-start)};
 }).filter(p=>p.text);
 if(template.show_signature&&signature?.body?.trim()){
  rich.push({text:'\n\n'},...parts(signature));
 }
 let plain='',html='';
 for(const [i,p] of rich.entries()){
  let content=escape(p.text).replace(/\r?\n/g,'<br>');
  if(p.bold)content='<strong>'+content+'</strong>';
  if(p.italic)content='<em>'+content+'</em>';
  if(p.href)content='<a href="'+escape(p.href)+'">'+content+'</a>';
  html+=content;
  plain+=p.text;
  if(p.href&&rich[i+1]?.href!==p.href&&p.text!==p.href)plain+=' ('+p.href+')';
 }
 return {body:rich.map(p=>p.text).join(''),rich,plain,html:'<div style="white-space:pre-wrap">'+html+'</div>'};
}
