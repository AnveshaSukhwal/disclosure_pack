import test from 'node:test';
import assert from 'node:assert/strict';
import {assemble,verify} from '../src/bundle.mjs';
test('protected snapshot is included in hashes and redacted from every publication',()=>{
  const hold={id:'demo',actor:'operator',at:'2026-12-17T12:00:00Z',history:[],issuePath:'/browse/DEMO-1',items:[{id:'jira:1',content:'passed'},{id:'confluence:2',title:'Secret title',content:'private drawing'}]};
  const {manifest,files}=assemble(hold);
  for(const value of Object.values(files)) assert.doesNotMatch(value,/Secret title|private drawing/);
  assert.match(files['index.csv'],/confluence:2.*protected, pending counsel/);
  assert.equal(verify(manifest,hold.items).ok,true);
  assert.deepEqual(verify(manifest,[{id:'jira:1',content:'edited'},{id:'jira:3'}]),{ok:false,missing:['confluence:2'],changed:['jira:1'],extra:['jira:3']});
});
