import assert from 'node:assert/strict';
import test from 'node:test';
import {registerHooks} from 'node:module';

const modules={
  '@forge/api':"export default globalThis.platform; export const route=(parts,...args)=>parts.reduce((s,v,i)=>s+v+(args[i]??''),'')",
  '@forge/kvs':"export const kvs=globalThis.store",
  '@forge/resolver':"export default class Resolver {calls={};define(k,fn){this.calls[k]=fn}getDefinitions(){return this.calls}}"
};
registerHooks({resolve(id,ctx,next){return Object.hasOwn(modules,id)?{url:'data:text/javascript,'+encodeURIComponent(modules[id]),shortCircuit:true}:next(id,ctx)}});
const records=new Map(),pages=[],issues=[],attachments=[];
globalThis.store={
  get:async k=>structuredClone(records.get(k)),
  async set(k,v,opts){if(opts?.keyPolicy==='FAIL_IF_EXISTS' && records.has(k))throw Error('duplicate');records.set(k,structuredClone(v))},
  transact(){const writes=[];return {set(k,v){writes.push([k,v]);return this},async execute(){for(const [k,v] of writes) await globalThis.store.set(k,v)}}}
};
const ok=value=>({ok:true,json:async()=>structuredClone(value)});
globalThis.platform={asUser:()=>({
  async requestJira(path,opts) {
    if(path.includes('mypermissions'))return ok({permissions:{ADMINISTER:{havePermission:true}}});
    if(path.includes('/project/'))return ok({key:'LAB',id:'7',issueTypes:[{id:'9',name:'Task'}]});
    if(path.endsWith('attachments')) {
      const file=opts.body.toString().match(/filename="([^"]+)"/)[1];attachments.push(file);return ok([{filename:file,id:String(attachments.length)}]);
    }
    if(opts?.method==='POST'){const fields=JSON.parse(opts.body).fields,id=String(issues.length+1);const item={id,key:'LAB-'+id,fields};issues.push(item);return ok({id,key:item.key})}
    return ok(issues[0]);
  },
  async requestConfluence(path,opts) {
    if(path.includes('/spaces?'))return ok({results:[{key:'DEMO',id:'8'}]});
    if(opts?.method==='POST'){const data=JSON.parse(opts.body);const p={id:String(pages.length+10),title:data.title,body:{storage:{value:data.body.value}}};pages.push(p);return ok({id:p.id})}
    return ok(pages[0]);
  }
})};
test('all nine Forge resolver steps with simulated Jira, Confluence and KVS',async()=>{
  const {handler,deleted}=await import('../src/index.js');
  const call=(action,payload,user='operator')=>handler[action]({context:{accountId:user},payload});
  const dest=await call('targets',{project:'LAB',space:'DEMO'});
  let j=await call('start',{...dest,type:'9'});
  await assert.rejects(call('status',{id:j.id},'different-user'));
  for(let step=0;step<9;step++) {
    j=await call('advance',{id:j.id,step});
    assert.equal(j.step,step+1);
    assert.equal((await call('advance',{id:j.id,step})).step,j.step);
  }
  assert.equal(j.result.ok,true);
  assert.deepEqual(j.evidence.find(row=>row.id==='confluence:10'),{id:'confluence:10',disclosure:'protected, pending counsel'});
  assert.deepEqual(j.attachments,attachments);
  assert.deepEqual(attachments,['manifest.json','index.csv','report.txt']);
  assert.equal(issues.length,2);assert.equal(pages.length,2);
  assert.doesNotMatch(pages[1].body.storage.value,/revision C/);
  await deleted({issue:{id:'1'}});await deleted({issue:{id:'1'}});
  assert.equal((await call('status',{id:j.id})).alert,true);
  assert.equal(records.get('hold:'+j.id).items.length,2);
});
