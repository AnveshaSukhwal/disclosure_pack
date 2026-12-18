import {operation} from './core.mjs';
try {
  const [op,...args]=process.argv.slice(2);
  const params=Object.fromEntries(args.map(arg=>{const i=arg.indexOf('=');if(i<1) throw new Error('Expected key=value');return [arg.slice(0,i),arg.slice(i+1)];}));
  if(op==='create') params.scope={type:params.type,value:params.value};
  let result=operation(op,params);
  if(op==='generate') while(result.status!=='complete') result=operation('resume',{jobId:result.id});
  console.log(JSON.stringify(result,null,2));
  if(op==='verify' && !result.ok) process.exitCode=2;
} catch(error) {console.error(error.message);process.exitCode=1;}
