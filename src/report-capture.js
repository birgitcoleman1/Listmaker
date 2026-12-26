export async function capturePage(){
 const {default:render}=await import('html2canvas');
 const width=window.innerWidth,height=window.innerHeight;
 const scale=Math.min(1.5,1500/width,1900/height);
 const canvas=await render(document.documentElement,{
  x:window.scrollX,y:window.scrollY,width,height,scale,
  backgroundColor:'#f6f8ef',logging:false,allowTaint:false,useCORS:false,
  ignoreElements:el=>el.hasAttribute('data-report-ui')||el.matches('iframe,video,input[type=password],input[type=hidden],[autocomplete="one-time-code"],[data-private]'),
  onclone:doc=>{
   doc.querySelectorAll('input,textarea,select').forEach(el=>{
    if(el.type==='checkbox'||el.type==='radio')return;
    el.value='';
    if('placeholder' in el)el.placeholder='Hidden in report';
   });
   doc.querySelectorAll('[contenteditable=true]').forEach(el=>{el.textContent='Hidden in report'});
  }
 });
 for(const quality of [.85,.65,.45]){
  const url=canvas.toDataURL('image/jpeg',quality);
  if(url.startsWith('data:image/jpeg;base64,')&&url.length<=1200000)return url;
 }
 throw Error('The screenshot could not be attached.');
}
