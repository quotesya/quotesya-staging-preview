/* QuotesYa Team: authenticated staff proposals, licensed manager review, shared summary library. */
(function(){
'use strict';
const $=id=>document.getElementById(id), fmt=n=>Number(n||0).toLocaleString('en-AU',{style:'currency',currency:'AUD'});
const node=(tag,txt,cls)=>{const x=document.createElement(tag);if(txt!=null)x.textContent=txt;if(cls)x.className=cls;return x};
const active=()=>!QY.isGuest&&QY.currentUser?.id;
const rpc=async(name,params={})=>{const uid=active();if(!uid)throw Error('Sign in first.');const {data,error}=await supabase.rpc(name,params);if(active()!==uid)throw Error('Session changed.');if(error)throw Error(error.message||'Request failed');return data};
let dlg,body,status,sessionId=null,loading=0;
function report(message,bad=false){status.textContent=message;status.className=bad?'qy3-error':'qy3-success'}
function btn(p,label,fn){const b=node('button',label,'qy3-button');b.type='button';b.onclick=async()=>{const uid=active();b.disabled=true;try{await fn()}catch(e){if(active()===uid)report(e.message||'Unable to complete this action.',true)}finally{b.disabled=false}};p.append(b);return b}
function input(p,label,type='text',v=''){const l=node('label',label,'qy3-label'),f=node(type==='textarea'?'textarea':'input');if(type!=='textarea')f.type=type;f.value=v;f.setAttribute('aria-label',label);l.append(f);p.append(l);return f}
function card(p,title){const s=node('section',null,'qy3-card');s.append(node('h3',title));p.append(s);return s}
function rows(p,d){for(const x of d.items||[])p.append(node('p',`${x.description} · ${x.qty} × ${fmt(x.rate)}`));p.append(node('strong',`Total ${fmt(d.total)} · GST ${fmt(d.gst)}`));if(d.notes)p.append(node('p',d.notes));}
async function copy(text){try{await navigator.clipboard.writeText(text);report('Copied.')}catch{const t=input(body,'Copy this value manually','text',text);t.readOnly=true;t.select()}}
async function render(){
 const uid=active(), seq=++loading;if(!uid){if(dlg.open)dlg.close();return}sessionId=uid;body.replaceChildren();report('Loading…');
 try{const ctx=await rpc('qy_team_context');if(active()!==uid||seq!==loading||!dlg.open)return;report('');
  if(ctx.role==='none'){const s=card(body,'Join your business team');s.append(node('p','Enter the private invitation code from your QuotesYa Team owner. Sign in with the same verified email address the owner invited.'));const code=input(s,'Invitation code');btn(s,'Join team',async()=>{await rpc('qy_team_join',{p_code:code.value.trim()});await render();report('You joined the team.')});if(QY.plan!=='team')btn(s,'See Team plan',()=>{dlg.close();goTab('pricing',null)});return}
  const info=card(body,ctx.business);info.append(node('p',`${ctx.role==='owner'?'Manager':'Staff'} · ${ctx.seat_count} of ${ctx.seat_limit} logins allocated. Your personal quotes remain separate from team proposals.`));
  const data=await rpc('qy_team_dashboard');if(active()!==uid||seq!==loading||!dlg.open)return;
  if(data.owner){
   const s=card(body,'Staff and invitations');const email=input(s,'Staff email','email');btn(s,'Create invitation code',async()=>{const r=await rpc('qy_team_invite',{p_email:email.value.trim()});const code=input(s,'Share this private code securely (expires in 7 days)','text',r.code);code.readOnly=true;btn(s,'Copy code',()=>copy(r.code));report('Invitation created. Share it directly with the nominated staff member.');email.value=''});
   for(const m of data.members){const row=node('div',null,'qy3-row');row.append(node('strong',m.name||m.email),node('p',m.email));btn(row,'Remove staff member',async()=>{if(!confirm(`Remove ${m.email} from your team? Previously approved business quotes remain with you.`))return;await rpc('qy_team_remove',{p_member:m.id});await render()});s.append(row)}
   for(const i of data.invites){const row=node('div',null,'qy3-row');row.append(node('p',`${i.email} · invite expires ${new Date(i.expires).toLocaleDateString('en-AU')}`));btn(row,'Revoke invite',async()=>{await rpc('qy_team_revoke',{p_invite:i.id});await render()});s.append(row)}
   if(!data.members.length)s.append(node('p','No staff members yet. Invite up to nine staff members (ten logins including the owner).'));
   const overview=card(body,'Manager dashboard');const drafts=data.drafts||[];const num=s=>drafts.filter(d=>d.state===s).length;const published=drafts.filter(d=>d.state==='approved');overview.append(node('p',`${num('pending')} awaiting approval · ${num('approved')} approved · ${num('returned')} returned`),node('p',`Approved quote value ${fmt(published.reduce((sum,d)=>sum+Number(d.total),0))} · ${published.filter(x=>['accepted','paid'].includes(x.quote_status)).length} accepted or paid`));
   const map=new Map();for(const d of drafts){const n=d.member_name;const v=map.get(n)||{proposed:0,approved:0,accepted:0};v.proposed++;if(d.state==='approved')v.approved++;if(['accepted','paid'].includes(d.quote_status))v.accepted++;map.set(n,v)}
   for(const [n,v] of map)overview.append(node('p',`${n}: ${v.proposed} proposals · ${v.approved} approved · ${v.accepted} accepted/paid`));overview.append(node('small','Summary uses the latest 200 team proposals. Payments and private customer data remain owner-only.'));
  }else{
   const s=card(body,'Submit a quote for manager approval');s.append(node('p','Build your quote in the normal quote editor, then return here. Required fields and line pricing are rechecked on the server. Only the manager can create a customer link; nothing is sent from this step.'));
   btn(s,'Open quote editor',()=>{dlg.close();goTab('quotes',null)});
   btn(s,'Submit current quote draft',async()=>{
    if(!QY.quoteGenerated)throw Error('Build your quote first.');if(QY.lineItems.some(x=>x.optional))throw Error('Remove optional items before submitting a team proposal.');
    const total=qyTotals();if(!confirm('Submit this quote draft to your manager? It will not be sent to the customer.'))return;
    await rpc('qy_team_submit',{p_customer:get('cust-name').trim(),p_email:get('cust-email').trim(),p_phone:get('cust-phone').trim(),p_suburb:get('cust-suburb').trim(),p_items:QY.lineItems.map(({description,qty,rate})=>({description,qty,rate})),p_gst:!!QY.opts.gst,p_discount:total.disc||0,p_notes:typeof qyTerms==='function'?qyTerms():'',p_validity:parseInt(get('q-valid'))||30});await render();report('Submitted for manager approval. No customer message has been sent.')
   });btn(s,'Leave team',async()=>{if(!confirm('Leave this business team? Your manager will retain past proposals.'))return;await rpc('qy_team_leave');await render()});
  }
  const inbox=card(body,data.owner?'Review staff proposals':'My proposals');if(!data.drafts.length)inbox.append(node('p','No proposals yet.'));
  for(const d of data.drafts){const row=node('div',null,'qy3-row');row.append(node('strong',`${d.customer_name} · ${d.state}`),node('p',`${d.member_name} · ${new Date(d.created_at).toLocaleDateString('en-AU')}`));rows(row,d);if(d.review_note)row.append(node('p',`Manager feedback: ${d.review_note}`));
   if(data.owner&&d.state==='pending'){row.append(node('p',[d.customer_email,d.customer_phone,d.suburb].filter(Boolean).join(' · ')));const note=input(row,'Review note (optional)','textarea');btn(row,'Approve and create customer link',async()=>{if(!confirm('Approve this proposal and create a customer-viewable quote under your business? No email is sent automatically.'))return;const uid=active(),result=await rpc('qy_team_review',{p_draft:d.id,p_approve:true,p_note:note.value});const link=new URL('quote.html',location.href).href+'#'+result.token;await render();if(active()!==uid||!dlg.open)return;const out=card(body,'Approved customer link');const f=input(out,'Copy customer quote link','text',link);f.readOnly=true;btn(out,'Copy customer link',()=>copy(link));report('Quote approved. Review it in History before sending.');if(typeof loadQuotesFromCloud==='function')await loadQuotesFromCloud(true)});btn(row,'Return for changes',async()=>{if(!note.value.trim())throw Error('Enter feedback so staff can correct the proposal.');await rpc('qy_team_review',{p_draft:d.id,p_approve:false,p_note:note.value});await render()})}
   if(data.owner&&d.state==='approved'&&d.quote_id)btn(row,'Open business quote in History',async()=>{dlg.close();await loadQuotesFromCloud(true);goTab('history',null);viewQuoteDetail(d.quote_id)});
   inbox.append(row);
  }
  const library=card(body,'Shared team quote library');library.append(node('small','Approved team quotes, with customer contact details and private financial records omitted from staff views.'));
  for(const l of data.library||[]){const row=node('div',null,'qy3-row');row.append(node('strong',l.summary),node('p',`${l.member_name} · ${fmt(l.total)} · ${l.status}`));library.append(row)}
  if(!data.library?.length)library.append(node('p','No approved team quotes yet.'));
 }catch(e){if(active()===uid&&seq===loading)report(e.message||'Unable to load Team workspace.',true)}
}
function open(){if(!active()){showToast('Sign in first.');return}if(!dlg.open)dlg.showModal();render()}
function init(){const bar=document.querySelector('#page-app .topbar');if(!bar)return;const b=btn(bar,'Team',open);b.id='qy-team-trigger';b.hidden=true;
 const edit=document.querySelector('#sc-quotes .ph');if(edit){const x=btn(edit,'Team workspace',open);x.id='qy-team-quote-trigger';x.hidden=true}
 dlg=node('dialog',null,'qy3-dialog');dlg.id='qy-team-dialog';const head=node('div',null,'qy3-head');head.append(node('h2','QuotesYa Team'));btn(head,'Close',()=>{dlg.close();body.replaceChildren()});dlg.append(head);status=node('p');status.setAttribute('role','status');dlg.append(status);body=node('div',null,'qy3-body');dlg.append(body);document.body.append(dlg);
 setInterval(()=>{const uid=active();b.hidden=!uid;const x=$('qy-team-quote-trigger');if(x)x.hidden=!uid;if(sessionId&&uid!==sessionId&&dlg.open){dlg.close();body.replaceChildren();status.textContent='';sessionId=null}},500);}
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
 window.qyOpenTeam=open;
})();
