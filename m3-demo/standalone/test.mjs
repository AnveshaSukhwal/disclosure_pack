import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {operation as op} from './core.mjs';
import {read} from './m5.mjs';
import {capture} from './provider.mjs';
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'m3-check-'));
process.env.M3_HOME=tmp;
const file=path.join(tmp,'export.json');
process.env.M3_DATA=file;
const original=JSON.parse(fs.readFileSync(new URL('./example.json',import.meta.url)));
const save=data=>fs.writeFileSync(file,JSON.stringify(data));
const create=(type,value)=>op('create',{actor:'Lee',reason:'private case note',scope:{type,value}}).id;
const query={releaseId:'2.4'};
const viewer='synthetic-release-reviewer';
function cli(...args) {
  const run=spawnSync(process.execPath,[fileURLToPath(new URL('./cli.mjs',import.meta.url)),...args],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);
  return JSON.parse(run.stdout);
}
test('hold lifecycle, independent capture, redaction and bundle verification',()=>{
  save(original);
  const holdId=create('release','2.4'), label=create('label','pump'), jql=create('jql','labels = pump');
  for(const h of [label,jql]) {
    assert.deepEqual(op('preview',{...query,holdId:h}).map(r=>r.id),['jira:101']);
    assert.deepEqual(op('preview',{releaseId:'2.5',holdId:h}).map(r=>r.id),['jira:303']);
  }
  assert.deepEqual(op('preview',{...query,holdId}).map(r=>r.id),['confluence:202','jira:101']);
  process.env.M3_DATA=fileURLToPath(new URL('./alternate.json',import.meta.url));
  const other=create('release','2.4');
  original.records[0].content='Edited';save(original);
  fs.unlinkSync(file);process.env.M3_DATA=file;
  assert.equal(cli('status','holdId='+holdId).count,2);
  const event={eventId:'evt-1',evidenceId:'jira:101'};
  for(let n=0;n<2;n++) assert.deepEqual(op('deleted',event).holdIds,[holdId,label,jql,other]);
  const p={...query,holdId,actor:'Lee'};
  op('classify',{...event,actor:'Lee',classification:'trade secret'});
  for(const h of [holdId,label,jql,other]) {
    assert.equal(op('history',{holdId:h}).events.filter(e=>e.event==='deletion alert' && e.holdId===h).length,1);
    assert.deepEqual(op('preview',{...p,holdId:h}).find(r=>r.id===event.evidenceId),{id:event.evidenceId,classification:'trade secret',marker:'protected, pending counsel'});
  }
  assert.deepEqual(read(viewer,'draftIndex',p)[1],{id:event.evidenceId,marker:'protected, pending counsel'});
  assert.ok(!JSON.stringify(read(viewer,'holdStatus',p)).includes('private'));
  assert.throws(()=>read(viewer,'release',p));assert.throws(()=>read('guest','draftIndex',p));
  op('release',{...p,reason:'Reviewed'});
  assert.equal(op('history',p).release.reason,'Reviewed');
  assert.ok(!op('deleted',{...event,eventId:'evt-2'}).holdIds.includes(holdId));
  const bundle=cli('generate','releaseId=2.4','holdId='+holdId,'actor=Lee');
  const params={jobId:bundle.id};
  assert.equal(op('resume',params).status,'complete');
  assert.equal(cli('verify','jobId='+bundle.id).ok,true);
  const dir=path.join(tmp,'private',bundle.id);
  const snap=id=>Buffer.from(id).toString('hex')+'.json';
  const snapshot=path.join(dir,snap('jira:101'));
  assert.match(fs.readFileSync(snapshot,'utf8'),/240 kPa/);
  const second=cli('generate','releaseId=2.4','holdId='+other,'actor=Lee');
  assert.match(fs.readFileSync(path.join(tmp,'private',second.id,snap('jira:101')),'utf8'),/Revised capture/);
  fs.writeFileSync(snapshot,'changed');fs.unlinkSync(path.join(dir,snap('confluence:202')));
  fs.writeFileSync(path.join(dir,snap('jira:extra')),'extra');
  assert.deepEqual(op('verify',params),{ok:false,manifestMatches:true,missing:['confluence:202'],changed:['jira:101'],extra:['jira:extra']});
});
test('invalid datasets and reference resolution',()=>{
  const data=structuredClone(original),scope={type:'release',value:'2.4'};
  save(data);assert.throws(()=>capture({type:'jql',value:'unknown'}),/Unsupported/);
  data.records.push(data.records[0]);save(data);assert.throws(()=>capture(scope),/Duplicate/);
  data.records.pop();delete data.records[0].content;save(data);assert.throws(()=>capture(scope),/Unavailable/);
  data.records[0].snapshotRef='content.txt';save(data);assert.throws(()=>capture(scope),/ENOENT/);
  fs.writeFileSync(path.join(tmp,'content.txt'),'resolved text');assert.equal(capture(scope).items[0].content,'resolved text');
});
test('chunk cursor survives restart and replay',()=>{
  const records=Array.from({length:65},(_,i)=>({...original.records[0],sourceId:String(i)}));
  save({records,gaps:[],jql:{}});
  const job=op('generate',{...query,actor:'Lee'});
  for(const completed of [32,64,65,65]) assert.equal(cli('resume','jobId='+job.id).completed,completed);
  assert.equal(cli('verify','jobId='+job.id).ok,true);
});
test.after(()=>fs.rmSync(tmp,{recursive:true,force:true}));
