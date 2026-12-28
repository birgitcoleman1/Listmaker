import React,{useEffect,useState} from 'react';

const help={
 'create and link contact':'Create a contact from the name and email in these notes and link it to this company.',
 'link existing contact':'Link the matching contact to this company and fill its email if missing.',
 'open contact':'Open the linked contact card.',
 'run cleanup':'Check this record. Exact matching company websites are filed automatically. Preview other changes.',
 'link a contact':'Enter four letters, then select a contact to link both cards.',
 'remove link':'Unlink these two cards without deleting either person.',
 'split and link contacts':'Keep the original history on the selected person and link separate cards for everyone.',
 'close cleanup':'Dismiss the suggestions without changing this record.',
 'apply cleanup':'Save the proposed changes to this record only.',
 'address':'Enter the company’s physical or mailing address.',
 'import notes':'Show remaining details from the imported spreadsheet.',
 'original import notes':'Expand the original spreadsheet details for this record.',
 'source notes':'Compare the suggested fields with the imported text.',
 'overview':'See upcoming tasks, stages and contact totals.',
 'home':'Return to your overview and upcoming tasks.',
 'contacts':'Find people, edit their details and review past conversations.',
 'companies':'Manage organizations and the details you use to identify them.',
 'events':'Record where you met people so you can link the event to contacts.',
 'network':'See referral contacts and introductions.', 'glossar':'Look up workspace terms and current stages.',
 'tasks':'Manage reminders, due dates and completed work.',
 'timeline':'Review recorded activity across your workspace.',
 'workflows':'Build timed sequences of emails, tasks and waiting periods.',
 'email templates':'Write reusable emails and choose whether to include a signature.',
 'categories':'Set contact groups and the delay for their reminders.',
 'import records':'Map worksheets and send drafts to ListCleaner for approval.',
 'inbox':'Read and organize messages from your connected mailbox.',
 'email settings':'Edit your signature and connect or verify your mailbox.',
 'workspace':'Choose the organization whose records you want to see.',
 'switch workspace':'Choose between Listmaker CRM and the website editor.',
 'sign out':'End your current sign-in session.',
 'more':'Open all sections, workspace settings and tooltip preferences.',
 'close more navigation':'Return to the current page.',
 'tooltips':'Turn help hints on or off in this browser.',
 'sign in':'Open your account with your email and password.',
 'create account':'Register a new account with this email address.',
 'forgot password?':'Request a password reset by email.',
 'birgit coleman website':'Go back to the public homepage.',
 'create workspace':'Create a separate workspace for your records.',
 'search records':'Find matching records in this section as you type.',
 'category filter':'Show only contacts in the selected category.',
 'mark as cleaned':'Review the saved lead before allowing workflow enrollment.',
 'confirm cleaned':'Make this lead eligible for workflows without starting one.',
 'return to imported':'Withdraw approval and stop pending workflow steps.',
 'confirm return':'Stop pending follow-ups until you review and enroll the contact again.',
 'active contacts':'Show contacts currently in your working list.',
 'deleted contacts':'Find removed contacts, review their history or restore them.',
 'edit':'Change this record and save your updates.',
 'save':'Save the current record in this workspace.',
 'cancel':'Discard the changes in this form.',
 'complete':'Mark this task as done and remove it from open reminders.',
 'edit contact':'Change personal details, company, or notes.',
 'delete contact':'Move this person to Deleted contacts while retaining their history.',
 'confirm deletion':'Stop active follow-ups and move this contact to Deleted contacts.',
 'restore contact':'Return this person to active contacts without restarting workflows.',
 'close contact':'Return to the contact list without saving unfinished edits.',
 'save changes':'Apply your edits to this contact.',
 'create category reminder':'Schedule a follow-up using this category’s reminder delay.',
 'refresh timeline':'Load the latest emails and activity for this contact.',
 'add to timeline':'Save this note to the contact’s history.',
 'start workflow':'Only reviewed contacts can start a sequence.',
 'already enrolled':'This contact already has an active follow-up sequence.',
 'stop workflow':'Cancel pending follow-ups for this person and retain history.',
 'start workflow':'Begin the selected follow-up sequence for this saved contact.',
 'set up a workflow':'Open Workflows to create or enable a sequence.',
 'view workflow':'Open the workflow responsible for this email.',
 'add step':'Append the selected action and delay to this sequence.',
 'remove':'Remove this step from the workflow.',
 'show workflow outbox':'Review recent sends and failures for this workflow.',
 'hide workflow outbox':'Collapse the sent-message list.',
 'refresh outbox':'Check for new messages and updated send statuses.',
 'edit email':'Edit the shared template used by this workflow step.',
 'save email':'Apply this template to future sends everywhere it is used.',
 'bold':'Make selected words bold or toggle bold for new text.',
 'italic':'Italicize selected words or toggle italics for new text.',
 'normal':'Clear formatting and links from the selection.',
 'link':'Select words first, then attach a web address to them.',
 'unlink':'Remove the link while keeping its visible text.',
 'apply link':'Attach this address to the selected text.',
 'cancel link':'Close the link editor without applying this address.',
 'link address':'Enter the destination website or a mailto address.',
 'message body':'Write the email and select text to format it.',
 'signature text':'Enter your sign-off, contact details and links here.',
 'show signature':'Include the current workspace signature below this email.',
 'save signature':'Update all future sends that have Show signature enabled.',
 'read message':'Expand or collapse the full email.',
 'save encrypted connection':'Store encrypted mailbox credentials for this account.',
 'verify imap & smtp connection':'Check whether the mailbox can receive and send mail.',
 'set up a desktop email client':'See connection details for your desktop mail app.',
 'official migadu connection settings':'Open the provider’s setup instructions.',
 'close setup guide':'Return to email settings.',
 'sync folder':'Fetch recent messages from the selected mailbox folder.',
 'sync older messages':'Fetch an earlier batch of messages from your mailbox.',
 'show more cached messages':'Load more previously synced messages.',
 'create folder':'Add this folder to your connected mailbox.',
 'move message':'Move the selected email to the chosen mailbox folder.',
 'archive':'Move the selected email to the mailbox archive.',
 'scan a business card':'Photograph or upload a card to fill in contact details.',
 'scan a card':'Read a business card and review the details before saving.',
 'take a photo':'Open the camera to capture a business card.',
 'choose from photos':'Read contact details from an existing card image.',
 'enter details manually':'Skip scanning and type the contact information.',
 'add contact manually':'Create a contact without a business card.',
 'cancel reading':'Stop recognition and return to the capture screen.',
 'close card capture':'Exit the contact capture screen.',
 'rotate & reread':'Rotate the image and read the card again.',
 'retake photo':'Choose a replacement photo for this card.',
 'trim surrounding background':'Crop the edges before reading the card again.',
 'read again with this trim':'Use the adjusted image to refill the contact fields.',
 'create new event':'Add an event without leaving this contact.',
 'create & select event':'Save the new event and associate it with this contact.',
 'notes & card text':'Review the scanned text or add notes before saving.',
 'save contact & continue':'Save the contact and review follow-up options.',
 'scan next card':'Start a fresh capture for another contact.',
 'done':'Finish and return to Listmaker.',
 'import contacts':'Upload an Excel file and match its columns before saving contacts.',
 'header row':'Choose the row containing the column names, skipping any report titles.',
 'spreadsheet':'Choose an Excel or CSV file to preview before importing.',
 'sheet':'Choose a worksheet from this file.',
 'duplicate email addresses':'Choose how to handle email addresses already in this workspace.',
 'import reviewed rows':'Import the mapped rows using the selected duplicate policy.',
 'step order':'Set where this step appears in the sequence.',
 'action':'Choose an email, a task or a pause.',
 'delay days':'Number of days to wait before this step. Zero means no delay.',
 'template':'Select the email to send for this step.',
 'enabled':'Allow this workflow to run for its workflow group.',
 'category':'Select the follow-up group for this contact.',
 'category code':'Match this workflow to a contact group.',
 'reminder days':'Set the number of days before a follow-up is due.',
 'company':'Choose a company or enter the company shown on the card.',
 'company id':'Choose the company associated with this record.',
 'contact id':'Choose the person associated with this record.',
 'where did you meet?':'Connect the contact to an event.',
 'additional emails':'Separate alternate addresses with commas.',
 'add a note':'Write a note to keep on this person’s timeline.',
 'folder':'Choose the mailbox folder to read or sync.',
 'message':'Select a message to move or archive.',
 'move to':'Choose the destination folder for the selected message.',
 'new folder':'Enter the name of the folder to create.',
 'mailbox email / username':'Use the full mailbox email address.',
 'mailbox password':'Enter the mailbox password for the encrypted connection.',
 'subject':'Enter the subject line recipients will see.',
 'due at':'Set the date and time for this task.',
 'starts at':'Set the date of the event.',
 'stage':'Choose the current stage of this opportunity.',
 'value':'Enter the estimated amount.',
 'currency':'Enter the currency code for this record.',
 'status':'Choose the current state of this task.',
 'code':'Enter the code used to identify this category.',
 'first name':'Use the given name that should appear in personalized greetings.',
 'last name':'Use the family name for this person and email templates.',
 'email':'Use the full email address, including the domain.',
 'phone':'Include the country code for international phone numbers.',
 'job title':'Record this person’s role at their organization.',
 'source':'Record where this introduction came from.',
 'outreach status':'Track your latest attempt to reach this person.',
 'relationship status':'Describe the current stage of this relationship.',
 'partner referrals':'Record introductions and referrals from partners.',
 'scope of work':'Summarize services or projects discussed with this person.',
 'notes':'Keep extra details with this record.',
 'contact notes':'Review or correct the text saved with the contact.',
 'name':'Give this record a recognizable name so you can find it later.',
 'website':'Enter the company’s website address.',
 'industry':'Record the company’s business sector.',
 'location':'Add the city, venue or region.',
 'event name':'Give the event a name you will recognize later.',
 'date (optional)':'Set the event date if known.',
 'title':'Give this task a short descriptive name.',
 'password':'Enter the password for this account.'
};

export function hintFor(el){
 const label=el.closest('label');
 const raw=el.getAttribute('aria-label')||label?.firstChild?.textContent||el.getAttribute('placeholder')||el.textContent;
 const key=raw.replace(/^[^\p{L}\d]+|[\s*→↗]+$/gu,'').replaceAll('_',' ').replace(/\s+/g,' ').toLowerCase();
 if(el.closest('.clean-row')&&el.type==='checkbox')return 'Include this record in the cleanup batch.';
 if(key.startsWith('use for '))return 'Save this website on the named company and remove its resolved URL from these notes.';
 if(key.startsWith('apply to '))return 'Review the number of selected records before saving.';
 if(el.matches('.contact-tile'))return 'Open this contact to edit details or review emails and history.';
 if(el.closest('.category-picker'))return 'Choose the follow-up priority and matching workflow.';
 if(el.matches('.formatted-email a'))return 'Open the linked destination in a new tab.';
 if(key.startsWith('map column'))return 'Choose where to import this column or skip it.';
 if(el.closest('.lead-filters'))return 'Filter contacts by their review status.';
 if(help[key])return help[key];
 if(key.startsWith('add '))return 'Create a new '+key.slice(4)+' in this workspace.';
 if(el.matches('input,textarea,select'))return (el.tagName==='SELECT'?'Choose ':'Enter ')+(key||'a value')+(el.required?' (required).':'.');
 return el.matches('a')?'Open this link.':raw.trim();
}
const pref='listmaker.tooltips';
export function useTooltips(){
 const [enabled,set]=useState(()=>{try{return localStorage.getItem(pref)!=='off'}catch{return true}});
 useEffect(()=>{
  try{localStorage.setItem(pref,enabled?'on':'off')}catch{}
  if(!enabled)return;
  const selector='button,a[href],input:not([type=hidden]),select,textarea,summary,[role=textbox],[role=switch],.category-picker label';
  let current,timer,tip,touch=false,held=null;
  function hide(){
   clearTimeout(timer);
   if(tip){
    tip.remove();
    const prior=current.getAttribute('aria-describedby')?.split(' ').filter(id=>id!==tip.id).join(' ');
    if(prior)current.setAttribute('aria-describedby',prior);else current.removeAttribute('aria-describedby');
   }
   tip=current=null;
  }
  function show(e){
   const el=e.target.closest?.(selector);
   if(!el||!el.closest('.shell,.welcome')||el===current)return;
   hide();current=el;
   timer=setTimeout(()=>{
    if(!el.isConnected||!el.getClientRects().length)return;
    const text=hintFor(el);
    if(!text)return;
    tip=document.createElement('div');tip.id='lm-tooltip';tip.role='tooltip';tip.textContent=text;
    (el.closest('dialog')||document.body).append(tip);
    el.setAttribute('aria-describedby',[el.getAttribute('aria-describedby'),tip.id].filter(Boolean).join(' '));
    const r=el.getBoundingClientRect(),box=tip.getBoundingClientRect();
    tip.style.left=Math.max(8,Math.min(innerWidth-box.width-8,r.left+(r.width-box.width)/2))+'px';
    tip.style.top=(r.top>box.height+12?r.top-box.height-7:Math.min(innerHeight-box.height-8,r.bottom+7))+'px';
   },touch?550:400);
  }
  const events={
   pointerover:e=>{if(e.pointerType!=='touch'){touch=false;show(e)}},
   pointerout:e=>{if(!touch&&current&&!current.contains(e.relatedTarget))hide()},
   pointerdown:e=>{held=null;hide();touch=e.pointerType==='touch';if(touch)show(e)},
   pointerup:()=>{if(touch&&tip){held=current;clearTimeout(timer);timer=setTimeout(hide,2600)}else if(touch)hide()},pointercancel:hide,
   focusin:e=>{if(!touch&&e.target.matches(':focus-visible'))show(e)},
   focusout:hide,keydown:()=>{touch=false;hide()},scroll:hide,click:e=>{
    if(held?.contains(e.target)){e.preventDefault();e.stopPropagation();held=null;return}
    hide();
   }
  };
  for(const [name,fn] of Object.entries(events))document.addEventListener(name,fn,true);
  return ()=>{hide();for(const [name,fn] of Object.entries(events))document.removeEventListener(name,fn,true)};
 },[enabled]);
 return <button className="tooltip-setting" type="button" role="switch" aria-label="Tooltips" aria-checked={enabled} onClick={()=>set(v=>!v)}>Tooltips <span>{enabled?'On':'Off'}</span></button>;
}
