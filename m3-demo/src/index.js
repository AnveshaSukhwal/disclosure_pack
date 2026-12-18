import api,{route} from '@forge/api';
import Resolver from '@forge/resolver';
import {kvs} from '@forge/kvs';
import {randomUUID} from 'node:crypto';
import {assemble,verify,escapeHtml} from './bundle.mjs';

const resolver=new Resolver();
const jira=(path,options)=>api.asUser().requestJira(path,options);
const wiki=(path,options)=>api.asUser().requestConfluence(path,options);
const post=data=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
async function json(response) {
  const r=await response;
  if(!r.ok) {
    const error=new Error('Atlassian returned HTTP '+r.status+'. Check the destination, app connection, required fields and permissions.');
    error.httpStatus=r.status;
    throw error;
  }
  return r.json();
}
async function authorize() {
  const p=await json(jira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`));
  if(!p.permissions.ADMINISTER?.havePermission) throw new Error('Jira administrator required.');
}
async function targets({project,space}) {
  if(!/^[A-Z][A-Z0-9_]*$/.test(project) || !/^[A-Za-z0-9_~-]+$/.test(space)) throw new Error('Enter a Jira project key and Confluence space key.');
  const [p,s]=await Promise.all([json(jira(route`/rest/api/3/project/${project}`)),json(wiki(route`/wiki/api/v2/spaces?keys=${space}`))]);
  const dest=s.results.find(r=>r.key===space);
  if(!dest) throw new Error('Space unavailable to signed-in user.');
  return {project:p.key,projectId:p.id,space:dest.key,spaceId:dest.id,types:p.issueTypes.filter(t=>!t.subtask).map(t=>({id:t.id,name:t.name}))};
}
resolver.define('targets',async ({payload})=>{await authorize();return targets(payload);});
const stages=['Seed Jira evidence','Seed Confluence evidence','Capture hold','Create Disclosure Request','Publish report','Attach manifest','Attach index','Attach report','Verify'];
const names=['manifest.json','index.csv','report.txt'];
async function view(job) {
  const alert=job.issue && await kvs.get('alert:'+job.issue.id);
  const manifest=job.step>=3 ? await kvs.get('manifest:'+job.id) : null;
  const evidence=manifest?.entries.map(({id})=>id.startsWith('confluence:')
    ? {id,disclosure:'protected, pending counsel'}
    : {id,disclosure:'Included',link:'/browse/'+job.issue.key}) ?? [];
  return {id:job.id,next:stages[job.step] || 'Complete',step:job.step,issueKey:job.request?.key,reportId:job.report?.id,space:job.dest.space,result:job.result,alert:Boolean(alert),evidence,attachments:Object.keys(job.attachments ?? {})};
}
resolver.define('start',async ({context,payload})=>{
  await authorize();
  const dest=await targets(payload);
  if(!dest.types.some(t=>t.id===payload.type)) throw new Error('Select an available issue type.');
  const job={id:randomUUID(),owner:context.accountId,step:0,dest,type:payload.type};
  await kvs.set('run:'+job.id,job);
  return view(job);
});
async function load(id,owner) {
  if(typeof id!=='string' || !/^[a-f0-9-]{36}$/.test(id)) throw new Error('Invalid run ID');
  const job=await kvs.get('run:'+id);
  if(!job || job.owner!==owner) throw new Error('Run unavailable');
  return job;
}
resolver.define('status',async ({context,payload})=>{await authorize();return view(await load(payload.id,context.accountId));});
resolver.define('verify',async ({context,payload})=>{
  await authorize();
  const j=await load(payload.id,context.accountId);
  const hold=await kvs.get('hold:'+j.id);
  if(!hold) throw new Error('Capture the hold first.');
  return verify(await kvs.get('manifest:'+j.id),hold.items);
});
const issue=(job,title)=>json(jira(route`/rest/api/3/issue`,post({fields:{project:{id:job.dest.projectId},issuetype:{id:job.type},summary:title+' ['+job.id+']',description:{type:'doc',version:1,content:[{type:'paragraph',content:[{type:'text',text:'Fictional pump release 2.4. Bench test passed at 240 kPa.'}]}]}}})));
const page=(job,title,body)=>json(wiki(route`/wiki/api/v2/pages`,post({spaceId:job.dest.spaceId,status:'current',title:title+' ['+job.id+']',body:{representation:'storage',value:body}})));
async function snapshot(job) {
  const [i,p]=await Promise.all([json(jira(route`/rest/api/3/issue/${job.issue.id}?fields=summary,description`)),json(wiki(route`/wiki/api/v2/pages/${job.page.id}?body-format=storage`))]);
  if(!i.fields?.description || !p.body?.storage?.value || String(i.id)!==job.issue.id || String(p.id)!==job.page.id) throw new Error('Source capture incomplete');
  const at=new Date().toISOString();
  const hold={id:job.id,at,actor:job.owner,issuePath:'/browse/'+i.key,items:[
    {id:'jira:'+i.id,title:i.fields.summary,content:i.fields.description},
    {id:'confluence:'+p.id,title:p.title,content:p.body.storage.value}],
    history:[{event:'held',actor:job.owner,timestamp:at,scope:'release 2.4'},{event:'classified',actor:job.owner,timestamp:at,id:'confluence:'+p.id,previous:'none',classification:'trade secret'}]};
  const {manifest}=assemble(hold);
  await kvs.transact().set('hold:'+job.id,hold).set('manifest:'+job.id,manifest).set('held:'+i.id,job.id).execute();
}
async function attach(job,name,value) {
  const boundary='m3'+randomUUID();
  const body='--'+boundary+'\r\nContent-Disposition: form-data; name="file"; filename="'+name+'"\r\nContent-Type: application/octet-stream\r\n\r\n'+value+'\r\n--'+boundary+'--\r\n';
  const result=await json(jira(route`/rest/api/3/issue/${job.request.id}/attachments`,{method:'POST',headers:{'X-Atlassian-Token':'no-check','Content-Type':'multipart/form-data; boundary='+boundary},body:Buffer.from(body)}));
  if(result[0]?.filename!==name) throw new Error('Attachment acknowledgement missing');
  return result[0].id;
}
resolver.define('advance',async ({context,payload})=>{
  await authorize();
  const j=await load(payload.id,context.accountId);
  if(j.step!==payload.step || j.step>=stages.length) return view(j);
  const lock='step:'+j.id+':'+j.step;
  await kvs.set(lock,true,{keyPolicy:'FAIL_IF_EXISTS'});
  try {
    // Keep an uncertain write locked until the operator reconciles it on the site.
    if(j.step===0) j.issue=await issue(j,'M3 evidence | Pump bench test 2.4');
    if(j.step===1) {const p=await page(j,'M3 evidence | Valve design 2.4','<p>Fictional restricted design. Valve revision C.</p>');j.page={id:p.id};}
    if(j.step===2) await snapshot(j);
    if(j.step===3) j.request=await issue(j,'Disclosure Request | Release 2.4');
    if(j.step>=4) {
      const hold=await kvs.get('hold:'+j.id);
      const manifest=await kvs.get('manifest:'+j.id);
      const result=verify(manifest,hold.items);
      if(!result.ok) throw new Error('Stored evidence failed verification: '+JSON.stringify(result));
      const {files}=assemble(hold);
      if(j.step===4) {const p=await page(j,'Disclosure report | Release 2.4','<pre>'+escapeHtml(files['report.txt'])+'</pre>');j.report={id:p.id};}
      if(j.step>=5 && j.step<=7) {
        const name=names[j.step-5];
        j.attachments ??= {};
        j.attachments[name]=await attach(j,name,files[name]);
      }
      if(j.step===8) j.result=result;
    }
    j.step++;
    await kvs.set('run:'+j.id,j);
  } catch(error) {
    // These responses are definitive rejections. Allow retry after the setup is corrected.
    if([400,401,403,404,413,415,429].includes(error.httpStatus)) await kvs.delete(lock);
    throw error;
  }
  return view(j);
});
export const handler=resolver.getDefinitions();
export async function deleted(event) {
  const id=event.issue?.id;
  if(id && await kvs.get('held:'+id)) {
    const key='alert:'+id;
    if(!await kvs.get(key)) await kvs.set(key,{id,timestamp:new Date().toISOString()},{keyPolicy:'FAIL_IF_EXISTS'});
  }
}
