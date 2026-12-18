import fs from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createHash,randomUUID} from 'node:crypto';
import {capture,classes,string,requireValue as check} from './provider.mjs';

const now=()=>new Date().toISOString();
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const marker='protected, pending counsel';
const root=()=>path.resolve(process.env.M3_HOME || '.m3');
function transaction(fn) {
  fs.mkdirSync(root(),{recursive:true});
  const db=new DatabaseSync(path.join(root(),'vault.sqlite'));
  try {
    db.exec('PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS vault (id INTEGER PRIMARY KEY, body TEXT); BEGIN IMMEDIATE');
    const stored=db.prepare('SELECT body FROM vault WHERE id=1').get();
    const state=stored?JSON.parse(stored.body):{holds:[],tags:{},jobs:[],events:[],ledger:[]};
    const result=fn(state);
    const body=JSON.stringify(state);
    if(body!==stored?.body) db.prepare('INSERT OR REPLACE INTO vault VALUES(1,?)').run(body);
    db.exec('COMMIT');
    return result;
  } finally { db.close(); }
}
function audit(s,event,actor,fields) {
  const entry={seq:s.ledger.length+1,prevHash:s.ledger.at(-1)?.entryHash ?? null,event,actor,timestamp:now(),...fields};
  s.ledger.push({...entry,entryHash:hash(JSON.stringify(entry))});
}
function find(list,id) {
  const item=list.find(i=>i.id===id);
  check(item,'Unknown ID');
  return item;
}
function select(s,{releaseId,holdId}) {
  check(string(releaseId),'Missing releaseId');
  const data=holdId?find(s.holds,holdId).capture:capture({type:'release',value:releaseId});
  const items=data.items.filter(i=>i.releaseIds.includes(releaseId)).sort((a,b)=>a.id<b.id?-1:1);
  check(items.length,'No matching evidence');
  return {...data,items,gaps:data.gaps.filter(g=>g.releaseId===releaseId)};
}
function index(s,items) {
  return items.map(i=>{
    const classification=s.tags[i.id] ?? i.classification;
    return classification==='none'?{id:i.id,classification,url:i.url}:{id:i.id,classification,marker};
  });
}
const status=h=>({id:h.id,status:h.status,count:h.capture.items.length,createdAt:h.createdAt});
const refs=id=>Object.fromEntries(['manifest.json','index.csv','report.txt'].map(name=>[name,path.join(root(),'bundles',id,name)]));
function jobView(j) {return {id:j.id,status:j.status,completed:j.cursor,total:j.items.length};}
function prepare(s,p) {
  const data=select(s,p);
  const id=randomUUID(), generatedAt=now(), rows=index(s,data.items);
  const ids=new Set(rows.map(r=>r.id));
  const applicable=s.holds.filter(h=>h.capture.items.some(i=>ids.has(i.id))).map(status);
  const entries=data.items.map(i=>({id:i.id,sha256:hash(JSON.stringify(i))}));
  if(p.holdId) for(const row of entries) check(find(s.holds,p.holdId).hashes[row.id]===row.sha256,'Held snapshot changed '+row.id);
  audit(s,'bundle prepared',p.actor,{jobId:id,holdId:p.holdId ?? null,releaseId:p.releaseId});
  const manifest={releaseId:p.releaseId,holdId:p.holdId ?? null,applicableHolds:applicable,generator:p.actor,generatedAt,entries,count:rows.length,
    classificationSummary:Object.fromEntries(classes.map(c=>[c,rows.filter(r=>r.classification===c).length])),
    gapSnapshot:{source:data.source,capturedAt:data.capturedAt,gaps:data.gaps.map(({ruleId,status,severity,evidenceIds})=>({ruleId,status,severity,evidenceIds}))},
    chainOfCustody:s.ledger.filter(e=>e.jobId===id || ids.has(e.evidenceId) || applicable.some(h=>h.id===e.holdId))};
  const job={id,status:'pending',cursor:0,items:data.items,manifest,rows};
  s.jobs.push(job);
  return jobView(job);
}
function atomic(file,data) {
  fs.mkdirSync(path.dirname(file),{recursive:true});
  const tmp=file+'.'+randomUUID()+'.tmp';
  fs.writeFileSync(tmp,data);
  fs.renameSync(tmp,file);
}
const filename=id=>Buffer.from(id).toString('hex')+'.json';
function advance(j) {
  if(j.status==='complete') return jobView(j);
  const files=refs(j.id);
  for(const item of j.items.slice(j.cursor,j.cursor+32)) {
    atomic(path.join(root(),'private',j.id,filename(item.id)),JSON.stringify(item));
    j.cursor++;
  }
  if(j.cursor===j.items.length) {
    const quote=v=>'"'+String(v??'').replaceAll('"','""')+'"';
    const csv=j.rows.map(r=>[r.id,r.classification,r.marker,r.url].map(quote).join(','));
    atomic(files['index.csv'],['id,classification,marker,url',...csv].join('\r\n')+'\r\n');
    atomic(files['report.txt'],['DISCLOSURE PACK | Local release report','Readiness tooling only. Seek counsel for disclosure decisions.','Release '+j.manifest.releaseId,'Generated '+j.manifest.generatedAt+' by '+j.manifest.generator,'Evidence items: '+j.cursor,'Gap records: '+j.manifest.gapSnapshot.gaps.length,...j.rows.map(r=>r.id+'  '+(r.marker || r.url)),'Custody events',...j.manifest.chainOfCustody.map(e=>[e.timestamp,e.actor,e.event].join(' | '))].join('\n'));
    atomic(files['manifest.json'],JSON.stringify(j.manifest,null,2));
    j.status='complete';
  }
  return jobView(j);
}
function verify(j) {
  check(j.status==='complete','Job pending');
  const manifest=JSON.parse(fs.readFileSync(refs(j.id)['manifest.json'],'utf8'));
  const dir=path.join(root(),'private',j.id);
  const actual=new Set(fs.existsSync(dir)?fs.readdirSync(dir):[]);
  const missing=[],changed=[];
  for(const e of j.manifest.entries) {
    const file=filename(e.id);
    if(!actual.delete(file)) missing.push(e.id);
    else if(hash(fs.readFileSync(path.join(dir,file)))!==e.sha256) changed.push(e.id);
  }
  const extra=[...actual].map(f=>/^(?:[0-9a-f]{2})+\.json$/.test(f)?Buffer.from(f.slice(0,-5),'hex').toString():f);
  const manifestMatches=JSON.stringify(manifest)===JSON.stringify(j.manifest);
  return {ok:manifestMatches && !missing.length && !changed.length && !extra.length,manifestMatches,missing,extra,changed};
}
export function operation(op,p={}) {
  return transaction(s=>{
    switch(op) {
      case 'create': {
        check(string(p.actor)&&string(p.reason),'Actor and reason required');
        const data=capture(p.scope);
        check(data.items.length,'No matching evidence');
        for(const i of data.items) s.tags[i.id] ??= i.classification;
        const h={id:randomUUID(),name:p.name || p.scope.value,scope:p.scope,createdBy:p.actor,createdAt:data.capturedAt,reason:p.reason,status:'active',capture:data,hashes:Object.fromEntries(data.items.map(i=>[i.id,hash(JSON.stringify(i))]))};
        s.holds.push(h);
        audit(s,'held',p.actor,{holdId:h.id});
        return status(h);
      }
      case 'release': {
        const h=find(s.holds,p.holdId);
        check(string(p.actor)&&string(p.reason),'Actor and reason required');
        if(h.status==='active') {
          h.status='released'; h.release={actor:p.actor,reason:p.reason,timestamp:now()};
          audit(s,'released',p.actor,{holdId:h.id});
        }
        return status(h);
      }
      case 'status': return status(find(s.holds,p.holdId));
      case 'history': {
        const h=find(s.holds,p.holdId);
        return {scope:h.scope,createdBy:h.createdBy,reason:h.reason,release:h.release,events:s.ledger.filter(e=>e.holdId===h.id || (e.event==='classified' && Object.hasOwn(h.hashes,e.evidenceId)))};
      }
      case 'deleted': {
        check(string(p.eventId)&&string(p.evidenceId),'Event and evidence IDs required');
        const prior=s.events.find(e=>e.eventId===p.eventId);
        if(prior) { check(prior.evidenceId===p.evidenceId,'Conflicting event ID');return prior; }
        const holdIds=s.holds.filter(h=>h.status==='active' && Object.hasOwn(h.hashes,p.evidenceId)).map(h=>h.id);
        const event={eventId:p.eventId,evidenceId:p.evidenceId,holdIds};
        for(const holdId of holdIds) audit(s,'deletion alert','local event handler',{holdId,eventId:p.eventId,evidenceId:p.evidenceId});
        s.events.push(event);return event;
      }
      case 'classify': {
        check(string(p.actor)&&classes.includes(p.classification),'Invalid actor or classification');
        const i=s.holds.flatMap(h=>h.capture.items).find(i=>i.id===p.evidenceId) ?? select(s,p).items.find(i=>i.id===p.evidenceId);
        check(i,'Unknown evidence');
        const previous=s.tags[i.id] ?? i.classification;
        if(previous!==p.classification) audit(s,'classified',p.actor,{evidenceId:i.id,previous,classification:p.classification});
        s.tags[i.id]=p.classification;
        return index(s,[i])[0];
      }
      case 'preview': return index(s,select(s,p).items);
      case 'generate': check(string(p.actor),'Actor required');return prepare(s,p);
      case 'resume': return advance(find(s.jobs,p.jobId));
      case 'job': return jobView(find(s.jobs,p.jobId));
      case 'outputs': {
        const job=find(s.jobs,p.jobId);
        check(job.status==='complete','Job pending');
        check(job.rows.every(r=>!r.url || (s.tags[r.id] ?? r.classification)==='none'),'Classification changed. Generate a fresh bundle.');
        return refs(p.jobId);
      }
      case 'verify': return verify(find(s.jobs,p.jobId));
      default: throw new Error('Unknown operation');
    }
  });
}
