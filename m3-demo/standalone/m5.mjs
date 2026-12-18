import {operation} from './core.mjs';
// Local fixture principal can view metadata for every record in its single workspace.
export function read(viewer,action,params) {
  if(viewer!=='synthetic-release-reviewer') throw new Error('Viewer denied');
  if(action==='holdStatus') return operation('status',params);
  if(action==='draftIndex') return operation('preview',params).map(({id,marker,url})=>marker?{id,marker}:{id,url});
  throw new Error('Unknown read operation');
}
