import {createHash} from 'node:crypto';
export const digest=value=>createHash('sha256').update(JSON.stringify(value),'utf8').digest('hex');
export function assemble(hold) {
  const entries=hold.items.map(item=>({id:item.id,sha256:digest(item)})).sort((a,b)=>a.id.localeCompare(b.id));
  const rows=entries.map(({id})=>id.startsWith('confluence:')?[id,'trade secret','protected, pending counsel','']:[id,'none','',hold.issuePath]);
  const manifest={releaseId:'2.4',holdId:hold.id,generator:hold.actor,generatedAt:hold.at,entries,count:entries.length,
    classificationSummary:{none:1,'trade secret':1},gapSnapshot:{source:'fictional release 2.4 scenario',capturedAt:hold.at,gaps:[{ruleId:'G1',status:'open',severity:'high'}]},chainOfCustody:hold.history};
  const files={'manifest.json':JSON.stringify(manifest,null,2),'index.csv':'id,classification,marker,link\r\n'+rows.map(r=>r.map(v=>'"'+v.replaceAll('"','""')+'"').join(',')).join('\r\n')+'\r\n',
    'report.txt':['Disclosure Pack | Fictional release 2.4','Readiness tooling only. Counsel reviews disclosure decisions.', 'Hold '+hold.id,'Captured '+hold.at,'Evidence items: 2. Open gaps: 1 (missing risk acceptance).',...rows.map(r=>r[0]+' '+(r[2] || r[3]))].join('\n')};
  return {manifest,files};
}
export function verify(manifest,items) {
  const found=new Map(items.map(i=>[i.id,digest(i)]));
  const missing=[],changed=[];
  for(const entry of manifest.entries) {
    if(!found.has(entry.id)) missing.push(entry.id);
    else if(found.get(entry.id)!==entry.sha256) changed.push(entry.id);
    found.delete(entry.id);
  }
  const extra=[...found.keys()];
  return {ok:!missing.length&&!changed.length&&!extra.length,missing,changed,extra};
}
export const escapeHtml=text=>text.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
