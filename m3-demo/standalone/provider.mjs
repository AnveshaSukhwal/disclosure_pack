import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
export function requireValue(ok, message) { if (!ok) throw new Error(message); }
export const string = v => typeof v === 'string' && v.trim().length > 0;
export const classes = ['none','confidential','trade secret','privileged-review'];
const strings = v => Array.isArray(v) && v.every(string);
export function capture(scope) {
  requireValue(scope && ['release','label','jql'].includes(scope.type) && string(scope.value),'Invalid scope');
  const file = fs.realpathSync(process.env.M3_DATA || fileURLToPath(new URL('./example.json',import.meta.url)));
  const {records,jql,gaps} = JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
  requireValue(Array.isArray(records) && Array.isArray(gaps) && jql && typeof jql === 'object' && !Array.isArray(jql),'Invalid export');
  const ids = new Set();
  const items = records.map(r => {
    requireValue(r && ['jira','confluence','external'].includes(r.source) && string(r.sourceId) && /^[A-Za-z0-9_-]+$/.test(r.sourceId),'Invalid source identity');
    const id = r.source+':'+r.sourceId;
    requireValue(!ids.has(id),'Duplicate identity '+id);
    ids.add(id);
    requireValue(strings(r.releaseIds) && r.releaseIds.length && strings(r.labels) && string(r.title) && string(r.category) && classes.includes(r.classification ?? 'none'),'Malformed record '+id);
    const url = new URL(r.url);
    requireValue(url.protocol === 'https:' && !url.username && !url.password,'Invalid link '+id);
    let content = r.content;
    if (Object.hasOwn(r,'snapshotRef')) {
      requireValue(string(r.snapshotRef),'Invalid snapshotRef '+id);
      const base = path.dirname(file);
      const target = fs.realpathSync(path.resolve(base,r.snapshotRef));
      const rel = path.relative(base,target);
      requireValue(rel && !rel.startsWith('..') && !path.isAbsolute(rel),'Invalid snapshot path');
      content = new TextDecoder('utf-8',{fatal:true}).decode(fs.readFileSync(target));
    }
    requireValue(string(content),'Unavailable contents '+id);
    return {id,source:r.source,sourceId:r.sourceId,releaseIds:r.releaseIds,labels:r.labels,category:r.category,title:r.title,url:url.href,content,classification:r.classification ?? 'none'};
  });
  for (const group of Object.values(jql)) requireValue(strings(group) && group.every(id=>ids.has(id)) && new Set(group).size===group.length,'Invalid JQL result');
  for (const g of gaps) requireValue(g && [g.releaseId,g.ruleId,g.severity,g.rationale].every(string) && ['open','acknowledged','resolved'].includes(g.status) && strings(g.evidenceIds) && g.evidenceIds.every(id=>ids.has(id)),'Malformed gap');
  if(scope.type==='jql') requireValue(Object.hasOwn(jql,scope.value),'Unsupported fixture JQL');
  return {items:items.filter(r=>scope.type==='jql'?jql[scope.value].includes(r.id):r[scope.type==='label'?'labels':'releaseIds'].includes(scope.value)),gaps,source:path.basename(file),capturedAt:new Date().toISOString()};
}
