const el=id=>document.getElementById(id);
let hold=localStorage.getItem('m3-hold'),job=localStorage.getItem('m3-job'),active=false,busy=false;
async function api(action,params={}) {
  const res=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,params})});
  const result=await res.json();if(!res.ok)throw Error(result.error);return result;
}
function remember(key,value){if(value)localStorage.setItem(key,value);else localStorage.removeItem(key);}
function controls(){
  el('hold').disabled=busy||active;
  for(const id of ['release','alert'])el(id).disabled=busy||!active;
  el('bundle').disabled=busy||!hold;el('verify').disabled=busy||!job;
  for(const select of document.querySelectorAll('select'))select.disabled=busy||!active;
}
async function act(fn){
  if(busy)return;busy=true;controls();el('message').textContent='';
  try{await fn();await render();}catch(e){el('message').textContent=e.message;}finally{busy=false;controls();}
}
function clearJob(){job=null;remember('m3-job',null);el('downloads').replaceChildren();el('result').textContent='';}
function cell(tr,value){const td=document.createElement('td');if(typeof value==='string')td.textContent=value;else td.append(value);tr.append(td);}
async function render(){
  let status;
  if(hold){try{status=await api('status',{holdId:hold});}catch(e){if(e.message!=='Unknown ID')throw e;hold=null;remember('m3-hold',null);clearJob();}}
  active=status?.status==='active';el('state').textContent=status?.status||'No hold';
  el('scope').textContent=hold?'Release 2.4 · '+hold:'Capture the release to record custody events.';
  const rows=await api('preview',{releaseId:'2.4',holdId:hold});el('rows').replaceChildren();
  el('count').textContent=rows.length;el('protected').textContent=rows.filter(r=>r.marker).length;
  for(const row of rows){
    const tr=document.createElement('tr'),select=document.createElement('select');
    select.setAttribute('aria-label','Classification for '+row.id);
    for(const label of ['none','confidential','trade secret','privileged-review'])select.add(new Option(label,label,false,row.classification===label));
    select.onchange=()=>act(async()=>{try{await api('classify',{evidenceId:row.id,classification:select.value});clearJob();}catch(e){select.value=row.classification;throw e;}});
    cell(tr,row.id);cell(tr,select);cell(tr,row.marker||'Included');el('rows').append(tr);
  }
  el('events').replaceChildren();
  if(hold){const history=await api('history',{holdId:hold});for(const e of history.events.slice().reverse()){
    const li=document.createElement('li');li.textContent=[new Date(e.timestamp).toLocaleTimeString(),e.event,e.evidenceId,e.classification].filter(Boolean).join(' · ');el('events').append(li);
  }}
  el('downloads').replaceChildren();
  if(job){for(const name of ['manifest.json','index.csv','report.txt']){
    const a=document.createElement('a');a.href='/download?id='+encodeURIComponent(job)+'&name='+name;a.textContent=name;el('downloads').append(a);
  }}
  controls();
}
el('hold').onclick=()=>act(async()=>{const result=await api('create',{scope:{type:'release',value:'2.4'},reason:'Fictional release review'});hold=result.id;remember('m3-hold',hold);clearJob();});
el('alert').onclick=()=>act(async()=>{await api('deleted',{evidenceId:'jira:101',eventId:'browser-demo-'+hold});el('message').textContent='Deletion event processed. The held snapshot is retained.';});
el('release').onclick=()=>act(()=>api('release',{holdId:hold,reason:'Fictional review complete'}));
el('bundle').onclick=()=>act(async()=>{
  let result=await api('generate',{releaseId:'2.4',holdId:hold});
  while(result.status!=='complete')result=await api('resume',{jobId:result.id});
  job=result.id;remember('m3-job',job);el('result').textContent='Bundle ready for verification.';
});
el('verify').onclick=()=>act(async()=>{const r=await api('verify',{jobId:job});el('result').textContent=(r.ok?'Verified':'Integrity check failed')+' · '+r.missing.length+' missing, '+r.extra.length+' extra, '+r.changed.length+' changed.';});
act(async()=>{});
