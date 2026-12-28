/* QuotesYa upgrade: owner-only workspace, no live actions until the tradie clicks. */
(function(){
"use strict";
const $=id=>document.getElementById(id), fmt=n=>Number(n||0).toLocaleString("en-AU",{style:"currency",currency:"AUD"}), own=()=>!QY.isGuest&&QY.currentUser?.id;
const el=(tag,txt,klass)=>{const x=document.createElement(tag);if(txt!=null)x.textContent=txt;if(klass)x.className=klass;return x};
const button=(p,txt,fn)=>{const b=el("button",txt,"qy3-button");b.type="button";b.onclick=async()=>{b.disabled=true;try{await fn()}catch(e){notice(e.message||"Could not complete this action",true)}finally{b.disabled=false}};p.append(b);return b};
const field=(parent,label,type="text",value="")=>{const l=el("label",label,"qy3-label"),x=el(type==="textarea"?"textarea":"input");if(type!=="textarea")x.type=type;if(type==="number"){x.min="0";x.step=".01"}x.value=value;l.append(x);parent.append(l);return x};
const section=(parent,title)=>{const s=el("section",null,"qy3-card");s.append(el("h3",title));parent.append(s);return s};
const notice=(msg,bad=false)=>{const n=$("qy3-notice");if(n){n.textContent=msg;n.className=bad?"qy3-error":"qy3-success"}else if(typeof showToast==="function")showToast(msg)};
const must=r=>{if(r.error)throw Error(r.error.message||"Request failed");return r.data};
async function auth(){const r=await supabase.auth.getSession();if(!r.data.session?.access_token)throw Error("Sign in again");return r.data.session.access_token}
async function edge(name,body){const jwt=await auth();const res=await supabase.functions.invoke(name,{headers:{Authorization:"Bearer "+jwt},body});return must(res)}
const eventsLabels={viewed:"Quote opened",accepted:"Quote accepted",declined:"Quote declined",paid:"Payment recorded",change_requested:"Customer change request",revision:"Revision created",variation:"Variation created"};
let dialog,body,current="notifications",selected="",pollOwner="",channel=null;
function totalCost(a,b){return Number(a||0)+Number(b||0)}
function margin(revenue,cost){return revenue>0?(revenue-cost)/revenue*100:null}
function recommended(cost,target){return Math.ceil((cost/(1-target/100))*100)/100}
function nonneg(v){const n=Number(v);if(!Number.isFinite(n)||n<0||n>10000000)throw Error("Enter a valid non-negative amount");return Math.round(n*100)/100}
window.qyUpgradeMath={margin,recommended,nonneg};
function quoteList(){return QY.cloudQuotes||[]}
function qBy(id){return quoteList().find(q=>String(q.id)===String(id))}
function title(q){return [q?.quote_number,q?.customer_name].filter(Boolean).join(" · ")||"Quote"}
async function refreshBadge(){
 const uid=own();
 const trigger=$("qy3-trigger");if(!trigger)return;
 trigger.hidden=!uid;
 if(!uid){if(channel){supabase.removeChannel(channel);channel=null}pollOwner="";if(dialog?.open)dialog.close();if(body)body.replaceChildren();trigger.textContent="🔔 Updates";return}
 if(pollOwner!==uid){
  if(channel)supabase.removeChannel(channel);
  pollOwner=uid;
  try{channel=supabase.channel("qy3-events-"+uid).on("postgres_changes",{event:"INSERT",schema:"public",table:"qy_events",filter:"owner_id=eq."+uid},()=>{refreshBadge();if(dialog?.open&&current==="notifications")render()}).subscribe()}catch{}
 }
 try{const r=await supabase.from("qy_events").select("id",{count:"exact",head:true}).eq("owner_id",uid).is("read_at",null);if(own()===uid&&!r.error)trigger.textContent="🔔 Updates"+(r.count?" ("+r.count+")":"")}catch{}
}
function show(tab="notifications",id=""){
 if(!own()){showToast("Sign in to use your workspace.");return}
 selected=id;current=tab;if(!dialog.open)dialog.showModal();render()
}
async function render(){
 if(!dialog.open||!own())return;
 const u=own(),tab=current;body.replaceChildren();$("qy3-notice").textContent="";
 try{
 if(tab==="notifications"){
  const [ev,req]=await Promise.all([
    supabase.from("qy_events").select("*").eq("owner_id",u).order("occurred_at",{ascending:false}).limit(100),
    supabase.from("qy_change_requests").select("*").eq("owner_id",u).is("resolved_at",null).order("created_at",{ascending:false}).limit(50)
  ]);
  if(current!==tab||own()!==u)return;
  const data=must(ev),requests=must(req);
  const s=section(body,"Notifications");
  button(s,"Mark all as read",async()=>{must(await supabase.from("qy_events").update({read_at:new Date().toISOString()}).eq("owner_id",u).is("read_at",null));await refreshBadge();await render()});
  if(!data.length)s.append(el("p","No new activity. Customer quote views, decisions and payments will appear here."));
  for(const e of data){const q=qBy(e.quote_id),r=el("div",null,"qy3-row");r.append(el("strong",(e.read_at?"":"● ")+(eventsLabels[e.kind]||e.kind)),el("span",title(q)+" · "+new Date(e.occurred_at).toLocaleString("en-AU")));if(e.detail)r.append(el("p",e.detail));button(r,"Open quote",async()=>{must(await supabase.from("qy_events").update({read_at:new Date().toISOString()}).eq("id",e.id).eq("owner_id",u));dialog.close();viewQuoteDetail(e.quote_id);refreshBadge()});s.append(r)}
  const cr=section(body,"Customer change requests");
  if(!requests.length)cr.append(el("p","No open customer requests."));
  for(const req of requests){const r=el("div",null,"qy3-row");r.append(el("strong",title(qBy(req.quote_id))),el("p",req.message));button(r,"Prepare revision / variation",()=>show("quotes",req.quote_id));button(r,"Resolve request",async()=>{must(await supabase.from("qy_change_requests").update({resolved_at:new Date().toISOString()}).eq("id",req.id).eq("owner_id",u));render()});cr.append(r)}
 }else if(tab==="quotes"){
  if(!qyPaid()){body.append(el("p","Pro unlocks pricing packages, revisions, variations, margin and profit tools. Free continues to include essential notifications and manual quoting."));button(body,"See plans",()=>{dialog.close();goTab("pricing",null)});return}
  const draft=section(body,"Prepare next quote (before sending)");
  draft.append(el("p","Add customer-selectable upgrades to the current quote and check the margin before sending."));
  const pfields=[2,3].map((slot,i)=>{const old=QY._v3PendingPackages?.find(x=>x.slot===slot)||{},r=el("div",null,"qy3-row");const label=field(r,"Package name","text",old.label||(i?"Premium":"Recommended"));const description=field(r,"Additional included scope","textarea",old.description||"");const amount=field(r,"Extra price ex GST","number",old.extra_ex_gst??"");draft.append(r);return {slot,label,description,amount}});
  button(draft,"Attach packages to current draft",()=>{if(!QY.quoteGenerated)throw Error("Build the base quote first.");const options=pfields.map(f=>({slot:f.slot,label:f.label.value.trim(),description:f.description.value.trim(),extra_ex_gst:nonneg(f.amount.value)}));if(options.some(x=>!x.label||!x.description)||options[1].extra_ex_gst<options[0].extra_ex_gst)throw Error("Enter two valid packages; Premium must not be cheaper than Recommended.");QY._v3PendingPackages=options;notice("Options staged for the current draft. They will publish before sending.")});
  button(draft,"Remove staged packages",()=>{QY._v3PendingPackages=null;notice("No optional packages will be attached.")});
  const dc=field(draft,"Estimated total job cost ex GST","number"),dt=field(draft,"Target gross margin %","number",30),dr=el("p");draft.append(dr);
  const calcDraft=()=>{const cost=Number(dc.value),target=Number(dt.value),sale=Number(qyTotals().net);if(dc.value===""||!Number.isFinite(cost)||cost<0||target<0||target>=100){dr.textContent="Enter valid cost and margin.";return}const m=margin(sale,cost);dr.textContent="Draft price ex GST "+fmt(sale)+" · margin "+(m==null?"—":m.toFixed(1)+"%")+" · recommended price "+fmt(recommended(cost,target))+(m!=null&&m<target?" — below target. Review your line prices.":"")};
  dc.oninput=dt.oninput=calcDraft;
  const sel=el("select");sel.setAttribute("aria-label","Select quote");sel.append(new Option("Select a quote",""));quoteList().forEach(q=>sel.append(new Option(title(q),q.id)));sel.value=selected;sel.onchange=()=>{selected=sel.value;render()};body.append(sel);
  const q=qBy(selected);if(!q){body.append(el("p","Choose an existing quote to manage its pricing and follow-up."));return}
  const s=section(body,"Good, Better, Best");
  s.append(el("p","Essential is your existing quote. Add two optional upgrades with exact scope and extra prices before GST. Only publish before the customer opens the quote."));
  const pk=must(await supabase.from("qy_packages").select("*").eq("quote_id",q.id).order("slot"));
  if(current!==tab||selected!==q.id)return;
  const fields=[2,3].map((slot,i)=>{const old=pk.find(x=>x.slot===slot)||{},r=el("div",null,"qy3-row");const label=field(r,"Package name","text",old.label||(i?"Premium":"Recommended"));const description=field(r,"Additional included scope","textarea",old.description||"");const amount=field(r,"Extra price ex GST","number",old.extra_ex_gst||"");s.append(r);return {slot,label,description,amount}});
  button(s,"Publish packages",async()=>{if(!confirm("Publish these optional packages? The existing base quote remains available."))return;const options=fields.map(f=>({slot:f.slot,label:f.label.value.trim(),description:f.description.value.trim(),extra_ex_gst:nonneg(f.amount.value)}));if(options.some(x=>!x.label||!x.description))throw Error("Add names and scope to both packages.");if(options[1].extra_ex_gst<options[0].extra_ex_gst)throw Error("Premium must not be cheaper than Recommended.");must(await supabase.rpc("qy_v3_publish_packages",{p_id:q.id,p_options:options}));notice("Packages published. Customer can select one when signing.")});
  const rev=section(body,["accepted","paid"].includes(q.status)?"New variation":"New quote revision");
  rev.append(el("p",["accepted","paid"].includes(q.status)?"Additional work is a separate quote; the accepted quote is unchanged.":"Creates a separately numbered quote and revokes the old unanswered link. Review scope and total carefully before creating."));
  const scope=field(rev,"Complete revised scope / variation scope","textarea"),price=field(rev,"Price before GST","number");const tax=field(rev,"Include GST (10%)","checkbox");tax.checked=Number(q.gst)>0;
  button(rev,"Create new linked quote",async()=>{const kind=["accepted","paid"].includes(q.status)?"variation":"revision";if(scope.value.trim().length<3||!price.value)throw Error("Enter scope and price.");if(!confirm("Create this "+kind+" at "+fmt(nonneg(price.value)*(tax.checked?1.1:1))+"?"))return;const id=must(await supabase.rpc("qy_v3_new_linked_quote",{p_parent:q.id,p_kind:kind,p_description:scope.value,p_price:nonneg(price.value),p_gst:tax.checked}));await loadQuotesFromCloud(true);selected=id;notice("Created. Open the new quote to review and send the customer link.");dialog.close();viewQuoteDetail(id)});
  const cost=section(body,"Profit protection");
  const c=must(await supabase.from("qy_job_costs").select("*").eq("quote_id",q.id).maybeSingle())||{};
  if(current!==tab||selected!==q.id)return;
  const estLab=field(cost,"Estimated labour cost ex GST","number",c.estimated_labour??""),estMat=field(cost,"Estimated materials and other costs ex GST","number",c.estimated_materials??""),actLab=field(cost,"Actual labour cost ex GST (optional)","number",c.actual_labour??""),actMat=field(cost,"Actual materials and other costs ex GST (optional)","number",c.actual_materials??""),target=field(cost,"Target gross margin %","number",c.target_margin??30);
  const result=el("p");cost.append(result);const calc=()=>{const sales=Number(q.total)-Number(q.gst||0),ec=totalCost(estLab.value,estMat.value),m=margin(sales,ec),t=Number(target.value);result.textContent=!(t>=0&&t<100)?"Target must be 0–99.99%.":"Estimated profit "+fmt(sales-ec)+" · margin "+(m==null?"unknown":m.toFixed(1)+"%")+" · target price ex GST "+fmt(recommended(ec,t))+(m!=null&&m<t?" — below target. Review pricing.":"")+(actLab.value!==""&&actMat.value!==""?" · Actual profit "+fmt(sales-totalCost(actLab.value,actMat.value)):"")};[estLab,estMat,actLab,actMat,target].forEach(x=>x.oninput=calc);calc();
  button(cost,"Save private job costs",async()=>{if(Number(target.value)>=100||Number(target.value)<0)throw Error("Target margin must be under 100%.");must(await supabase.from("qy_job_costs").upsert({quote_id:q.id,owner_id:u,estimated_labour:nonneg(estLab.value),estimated_materials:nonneg(estMat.value),actual_labour:actLab.value===""?null:nonneg(actLab.value),actual_materials:actMat.value===""?null:nonneg(actMat.value),target_margin:nonneg(target.value),updated_at:new Date().toISOString()}));notice("Costs saved privately; not shared with the customer.")});
 }else if(tab==="followups"){
  const s=section(body,"Smart follow-ups");s.append(el("p","Quotes awaiting a response for three days or longer. Review before sending a reminder."));
  const list=quoteList().filter(q=>["sent","viewed"].includes(q.status)&&Date.now()-Date.parse(q.viewed_at||q.sent_at||q.created_at)>=3*86400000&&Date.now()<Date.parse(q.sent_at||q.created_at)+Number(q.validity_days||30)*86400000);
  if(!list.length)s.append(el("p","You're all caught up."));
  for(const q of list){const r=el("div",null,"qy3-row");r.append(el("strong",title(q)),el("span",q.viewed_at?"Viewed, not accepted":"Not yet opened"));button(r,"Send reminder",async()=>{if(!confirm("Send a reminder to the saved customer email?"))return;const res=await edge("send-quote-reminder",{quoteId:q.id});if(!res.ok)throw Error("Reminder not delivered.");notice("Reminder sent.")});s.append(r)}
  if(qyPaid()){
   const cfg=must(await supabase.from("qy_followup_settings").select("*").eq("owner_id",u).maybeSingle())||{};
   const auto=section(body,"Automatic customer reminders");auto.append(el("p","Opt in to a single reminder on unanswered, unexpired quotes. The existing tradie email digest is unchanged."));
   const enabled=field(auto,"Allow automatic customer emails","checkbox");enabled.checked=!!cfg.enabled;
   const days=field(auto,"Days since last update (2–30)","number",cfg.days||3);days.min=2;days.max=30;days.step=1;
   button(auto,"Save reminder preference",async()=>{const n=Number(days.value);if(!Number.isInteger(n)||n<2||n>30)throw Error("Choose 2–30 days.");if(enabled.checked&&!confirm("Enable automatic customer quote reminders?"))return;must(await supabase.from("qy_followup_settings").upsert({owner_id:u,enabled:enabled.checked,days:n}));notice("Reminder preference saved.")});
  }
 }else if(tab==="insights"){
  const s=section(body,"Business insights");
  if(!qyPaid()){s.append(el("p","Upgrade to Pro for private profitability insights."));return}
  const rows=must(await supabase.from("qy_job_costs").select("*").eq("owner_id",u));if(current!==tab)return;
  const matched=rows.map(r=>({r,q:qBy(r.quote_id)})).filter(x=>x.q);
  const actual=matched.filter(x=>x.r.actual_labour!=null&&x.r.actual_materials!=null);
  const rev=actual.reduce((n,x)=>n+Number(x.q.total)-Number(x.q.gst||0),0);
  const costs=actual.reduce((n,x)=>n+totalCost(x.r.actual_labour,x.r.actual_materials),0);
  const estimate=actual.reduce((n,x)=>n+totalCost(x.r.estimated_labour,x.r.estimated_materials),0);
  s.append(el("p","Completed cost records: "+actual.length),el("strong","Actual gross profit "+fmt(rev-costs)),el("p",actual.length?"Actual costs "+fmt(costs)+" vs estimate "+fmt(estimate)+". Margin "+(margin(rev,costs)?.toFixed(1)||"—")+"%.":"Enter actual costs to compare your estimates."));
  const over=actual.filter(x=>totalCost(x.r.actual_labour,x.r.actual_materials)>totalCost(x.r.estimated_labour,x.r.estimated_materials));
  if(over.length)s.append(el("p",over.length+" job(s) exceeded estimated costs. Review the labour and materials allowance for similar work."));
  const low=matched.filter(x=>{const m=margin(Number(x.q.total)-Number(x.q.gst||0),totalCost(x.r.estimated_labour,x.r.estimated_materials));return m!=null&&m<Number(x.r.target_margin)});
  if(low.length)s.append(el("p",low.length+" quote(s) are below your own target margin. Review the exact costs and scope before quoting."));
  s.append(el("small","Calculations use your entered costs, not invented AI estimates."));
  button(s,"Generate AI business insights",async()=>{const r=await edge("business-insights",{});if(!r.insights)throw Error("No AI insight returned.");const out=el("p",r.insights);out.style.whiteSpace="pre-wrap";s.append(out)});

 }else if(tab==="payments"){
  const s=section(body,"Secure card payments");
  s.append(el("p","Manual bank transfer remains available. Card payments are routed to your verified Stripe Connect account; a successful signed webhook confirms the payment."));
  const d=await edge("create-payment",{action:"connect_status"});if(current!==tab)return;
  s.append(el("p",d.ready?"Your connected account is ready.":d.connected?"Finish verification on Stripe.":"Connect your own Stripe account to accept card payments."));
  button(s,d.ready?"Review Stripe onboarding":"Connect Stripe account",async()=>{if(!confirm("Open Stripe’s secure business onboarding?"))return;const r=await edge("create-payment",{action:"connect"});if(!/^https:\/\/connect\.stripe\.com\//.test(r.url||""))throw Error("Unexpected Stripe link");location.assign(r.url)});
 }else if(tab==="offline"){
  const s=section(body,"Offline draft mode");s.append(el("p",navigator.onLine?"Online. You can save a local draft before travelling.":"Offline. Draft changes stay on this device; nothing is sent."));
  button(s,"Save current quote draft",()=>{saveDraft();notice("Draft saved on this device.");});
  button(s,"Restore saved quote draft",()=>{dialog.close();goTab("quotes",null);loadDraft()});
  s.append(el("small","Use a private device. Send or generate AI quotes only after reconnecting."));
  const link=el("a","Open standalone offline quote editor");link.href="offline-draft.html";s.append(link);
  button(s,"Import standalone offline draft",()=>{
   const d=JSON.parse(localStorage.getItem("qy_offline_manual_v3")||"null");
   if(!d||!Array.isArray(d.lines)||!d.lines.length)throw Error("No saved offline draft on this device.");
   if(d.lines.length>100||d.lines.some(l=>!l.description||l.description.length>240||!(Number(l.qty)>0)||!Number.isFinite(Number(l.rate))||Number(l.rate)<0))throw Error("Review unfinished offline line items first.");
   if(!confirm("Import this draft into the current signed-in account? Existing unsent draft will be replaced."))return;
   dialog.close();goTab("quotes",null);resetQuote();
   $("cust-name").value=String(d.customer||"").slice(0,200);$("job-desc").value=String(d.scope||"").slice(0,8000);
   QY.lineItems=d.lines.map(l=>({description:l.description,qty:Number(l.qty),rate:Number(l.rate)}));
   QY.quoteGenerated=true;qyGST(!!d.gst);
   for(const id of ["li-card","opts-card","p-content"])if($(id))$(id).style.display="block";
   if($("p-empty"))$("p-empty").style.display="none";if($("p-actions"))$("p-actions").style.display="flex";
   renderLI();updatePreview();saveDraft();showToast("Offline draft imported. Review all details before sending.");
  });
 }
 }catch(e){if(current===tab)notice(e.message||"Unable to load workspace. Apply the database upgrade first.",true)}
}
function init(){
 const bar=document.querySelector("#page-app .topbar");if(!bar)return;
 const b=el("button","🔔 Updates","qy3-trigger");b.id="qy3-trigger";b.onclick=()=>show();b.hidden=true;bar.append(b);
 const edit=document.querySelector("#sc-quotes .ph");if(edit){const tools=el("button","Pro quote tools","qy3-button");tools.type="button";tools.onclick=()=>show("quotes");edit.append(tools)}
 dialog=el("dialog",null,"qy3-dialog");dialog.id="qy3-dialog";
 const head=el("div",null,"qy3-head");head.append(el("h2","QuotesYa workspace"));button(head,"Close",()=>dialog.close());dialog.append(head);
 const nav=el("nav",null,"qy3-nav");for(const [id,label] of [["notifications","Notifications"],["quotes","Quote tools"],["followups","Follow-ups"],["insights","Insights"],["payments","Payments"],["offline","Offline drafts"]])button(nav,label,()=>{current=id;render()});dialog.append(nav);
 const n=el("p");n.id="qy3-notice";n.setAttribute("role","status");dialog.append(n);body=el("div",null,"qy3-body");dialog.append(body);document.body.append(dialog);
 const css=el("style");css.textContent=".qy3-trigger,.qy3-button{font:inherit;border:1px solid #a8c8bd;border-radius:9px;background:#eaf5f0;color:#124d3a;padding:8px 12px;cursor:pointer;font-weight:650}.qy3-trigger{white-space:nowrap;margin-left:auto}.qy3-button:disabled{opacity:.6}.qy3-dialog{border:0;border-radius:20px;width:min(720px,94vw);max-height:88dvh;padding:22px;background:#fff;color:#153e31;box-shadow:0 12px 60px #102e4060}.qy3-dialog::backdrop{background:#09261ca0}.qy3-head,.qy3-nav{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.qy3-head{justify-content:space-between}.qy3-nav{margin:12px 0}.qy3-body{display:grid;gap:12px}.qy3-card{border:1px solid #d0e3da;border-radius:12px;padding:12px;display:grid;gap:10px}.qy3-row{border-top:1px solid #e8eee9;padding:12px 0;display:grid;gap:6px}.qy3-label{display:grid;gap:5px;font-size:13px;font-weight:600}.qy3-dialog input,.qy3-dialog textarea,.qy3-dialog select{font:inherit;padding:9px;border:1px solid #b5d0c5;border-radius:8px;width:100%;color:#153e31;background:#fff}.qy3-dialog input[type=checkbox]{width:auto;justify-self:start}.qy3-error{color:#ac2922}.qy3-success{color:#14704e}@media(max-width:730px){.qy3-trigger{position:fixed;right:12px;bottom:85px;z-index:70;font-size:12px;box-shadow:0 2px 12px #143e3130}.qy3-dialog{padding:12px}}";document.head.append(css);
 setInterval(()=>{if(typeof QY!=="undefined")refreshBadge()},30000);refreshBadge();
 window.addEventListener("online",()=>{notice("Online again. Review your saved draft before sending.");refreshBadge()});
 window.addEventListener("offline",()=>{if(own())saveDraft();notice("Offline. Your draft remains on this device.")});
 window.addEventListener("pagehide",()=>{if(own()&&QY.quoteGenerated)saveDraft()});
 const original=window.qySendReviewed; if(typeof original==="function")window.qySendReviewed=function(){if(!navigator.onLine){saveDraft();showToast("Offline: draft saved. Reconnect to send.");return;}return original.apply(this,arguments)};
 if("serviceWorker" in navigator && location.protocol!=="file:")navigator.serviceWorker.register("qy-offline-sw.js").catch(()=>{});
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();
window.qyOpenUpgrade=show;
window.qyRefreshUpgradeBadge=refreshBadge;
})();
