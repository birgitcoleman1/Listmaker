import React,{useEffect,useRef,useState} from 'react';
import {parts,safeLink} from './rich-email.js';

export function EmailBody({record}){
 return <div className="formatted-email">{parts(record).map((p,i)=>{
  let child=p.text;
  if(p.bold)child=<strong>{child}</strong>;
  if(p.italic)child=<em>{child}</em>;
  return p.href?<a key={i} href={p.href} target="_blank" rel="noopener noreferrer">{child}</a>:<React.Fragment key={i}>{child}</React.Fragment>;
 })}</div>;
}

function readEditor(root){
 const result=[];
 function visit(node,style){
  if(node.nodeType===3){if(node.data)result.push({...style,text:node.data});return}
  if(node.nodeType!==1)return;
  if(node.tagName==='BR'){
   // A trailing browser placeholder keeps the caret on an empty line.
   if(node.nextSibling)result.push({text:'\n'});
   return;
  }
  if(node!==root&&node.previousSibling&&(['DIV','P'].includes(node.tagName)||['DIV','P'].includes(node.previousSibling.nodeName)))result.push({text:'\n'});
  const next={...style};
  if(['B','STRONG'].includes(node.tagName)||node.style.fontWeight==='bold')next.bold=true;
  if(['I','EM'].includes(node.tagName)||node.style.fontStyle==='italic')next.italic=true;
  if(node.tagName==='A')next.href=safeLink(node.getAttribute('href'));
  for(const child of node.childNodes)visit(child,next);
 }
 visit(root,{});
 return result;
}

export default function RichEmail({record,signature=false}){
 const editor=useRef(null),saved=useRef(null),body=useRef(null),rich=useRef(null);
 const [url,setUrl]=useState(null),[error,setError]=useState('');
 const [active,setActive]=useState({});
 function sync(){
  const spans=readEditor(editor.current);
  body.current.value=spans.map(s=>s.text).join('');
  rich.current.value=JSON.stringify(spans);
 }
 useEffect(()=>{
  const root=editor.current;
  root.replaceChildren();
  for(const p of parts(record)){
   let el=document.createTextNode(p.text);
   for(const tag of [p.bold&&'b',p.italic&&'i',p.href&&'a'].filter(Boolean)){
    const wrapper=document.createElement(tag);
    if(tag==='a')wrapper.href=p.href;
    wrapper.append(el);el=wrapper;
   }
   root.append(el);
  }
  sync();
  function track(){
   const sel=window.getSelection();
   if(!sel?.rangeCount||!root.contains(sel.getRangeAt(0).commonAncestorContainer))return;
   saved.current=sel.getRangeAt(0).cloneRange();
   setActive({bold:document.queryCommandState('bold'),italic:document.queryCommandState('italic')});
  }
  document.addEventListener('selectionchange',track);
  return ()=>document.removeEventListener('selectionchange',track);
 },[record.id]);
 function restore(){
  editor.current.focus();
  const sel=window.getSelection();
  if(saved.current&&editor.current.contains(saved.current.commonAncestorContainer)){
   sel.removeAllRanges();sel.addRange(saved.current);
  }
  return sel;
 }
 function command(cmd,arg){
  const sel=restore();
  setError('');
  if(cmd==='normal'){
   document.execCommand('unlink');
   document.execCommand('removeFormat');
   if(sel.isCollapsed)for(const name of ['bold','italic'])if(document.queryCommandState(name))document.execCommand(name);
  }else document.execCommand(cmd,false,arg);
  sync();setUrl(null);
 }
 function openLink(){
  const sel=restore();
  const node=sel.anchorNode;
  const anchor=(node?.parentElement?.closest('a'));
  if(anchor&&sel.isCollapsed)sel.selectAllChildren(anchor);
  if(!sel.toString().trim()){setError('Select the words you want to link first.');return}
  saved.current=sel.getRangeAt(0).cloneRange();
  setError('');setUrl(anchor?.href||'');
 }
 function apply(){
  const value=url.trim();
  const target=safeLink(/^[\w+.-]+:/.test(value)?value:'https://'+value);
  if(!target){setError('Enter a valid website or mailto link.');return}
  command('createLink',target);
 }
 return <div className="rich-field">
  <strong>{signature?'Signature':'Message'}</strong>
  <div className="rich-tools" role="group" aria-label="Text formatting" onMouseDown={e=>e.preventDefault()}>
   <button type="button" aria-pressed={!!active.bold} onClick={()=>command('bold')}><b>Bold</b></button>
   <button type="button" aria-pressed={!!active.italic} onClick={()=>command('italic')}><i>Italic</i></button>
   <button type="button" onClick={()=>command('normal')}>Normal</button>
   <button type="button" onClick={openLink}>Link</button>
   <button type="button" onClick={()=>command('unlink')}>Unlink</button>
  </div>
  {url!==null&&<div className="rich-link">
   <input autoFocus aria-label="Link address" placeholder="https://example.com" value={url} onChange={e=>setUrl(e.target.value)} onKeyDown={e=>{
    if(e.key==='Enter'){e.preventDefault();apply()}
    if(e.key==='Escape'){e.preventDefault();setUrl(null);setError('');restore()}
   }}/>
   <button type="button" onClick={apply}>Apply link</button>
   <button className="secondary" type="button" onClick={()=>{setUrl(null);setError('');restore()}}>Cancel link</button>
  </div>}
  {error&&<p role="alert" className="error">{error}</p>}
  <div ref={editor} role="textbox" aria-label={signature?'Signature text':'Message body'} aria-multiline="true" className="formatted-email rich-editor" contentEditable suppressContentEditableWarning
   onInput={sync} onDrop={e=>e.preventDefault()} onPaste={e=>{e.preventDefault();document.execCommand('insertText',false,e.clipboardData.getData('text/plain'));sync()}}
   onKeyDown={e=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();openLink()}}}/>
  <input ref={body} type="hidden" name="body"/><input ref={rich} type="hidden" name="rich_body"/>
  {!signature&&<><small>Select text to format it. Use {'{{first_name}}'} or {'{{last_name}}'} to personalize your message.</small><SignatureOption record={record}/></>}
 </div>;
}

export function templateFields(form){
 const values=Object.fromEntries(new FormData(form));
 if(!values.body.trim())throw Error('Enter a message before saving.');
 const toggle=form.elements.show_signature;
 if(toggle&&!toggle.disabled)values.show_signature=toggle.checked;
 values.rich_body=JSON.parse(values.rich_body);
 return values;
}

export function WorkflowEmail({template,onSave,busy}){
 const [editing,setEditing]=useState(false),[error,setError]=useState('');
 if(!template)return <p>No email template selected.</p>;
 if(!editing)return <div className="step-email"><strong>{template.name}</strong><p>{template.subject}</p>
  <TemplatePreview record={template}/><button type="button" className="secondary" onClick={()=>setEditing(true)}>Edit email</button></div>;
 return <form className="step-email" onSubmit={async e=>{
  e.preventDefault();
  try{await onSave(templateFields(e.currentTarget));setEditing(false)}catch(err){setError(err.message)}
 }}>
  <p>Saving updates “{template.name}” everywhere it’s used, including future workflow emails.</p>
  <label>Subject<input required name="subject" defaultValue={template.subject}/></label>
  <RichEmail record={template}/>
  {error&&<p role="alert" className="error">{error}</p>}
  <button disabled={busy}>Save email</button>{' '}<button type="button" className="secondary" onClick={()=>{setError('');setEditing(false)}}>Cancel</button>
 </form>;
}

export const SignatureContext=React.createContext({});
function SignatureOption({record}){
 const {record:signature,error}=React.useContext(SignatureContext);
 const [enabled,set]=useState(!!record.show_signature);
 return <div className="signature-option">
  <label><input type="checkbox" name="show_signature" checked={enabled} disabled={!signature} onChange={e=>set(e.target.checked)}/>Show signature</label>
  {error&&<small>{error}</small>}
  {enabled&&signature&&(signature.body?<EmailBody record={signature}/>:<small>Add a signature under Email settings before sending.</small>)}
 </div>;
}
export function TemplatePreview({record}){
 const {record:signature}=React.useContext(SignatureContext);
 return <><EmailBody record={record}/>{record.show_signature&&signature?.body&&<EmailBody record={signature}/>}</>;
}
