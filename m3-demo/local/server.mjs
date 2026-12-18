import http from 'node:http';
import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {operation} from '../standalone/core.mjs';
const port=Number(process.env.M3_PORT || 4173);
const origin='http://127.0.0.1:'+port;
process.env.M3_HOME ??= fileURLToPath(new URL('../.m3/browser-demo',import.meta.url));
const assets={'/':['index.html','text/html'],'/style.css':['style.css','text/css'],'/app.js':['app.js','text/javascript']};
const operations=['preview','status','history','create','release','classify','deleted','generate','resume','verify','job'];
http.createServer(async(req,res)=>{
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"default-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'");
  try {
    if(req.headers.host!==new URL(origin).host) throw Error('Unexpected host');
    const url=new URL(req.url,origin);
    if(req.method==='GET' && Object.hasOwn(assets,url.pathname)){
      const [name,mime]=assets[url.pathname];
      res.setHeader('Content-Type',mime+'; charset=utf-8');res.end(fs.readFileSync(new URL(name,import.meta.url)));return;
    }
    if(req.method==='GET' && url.pathname==='/download'){
      const name=url.searchParams.get('name');
      if(!['manifest.json','index.csv','report.txt'].includes(name))throw Error('Unknown file');
      const files=operation('outputs',{jobId:url.searchParams.get('id')});
      res.setHeader('Content-Disposition','attachment; filename="'+name+'"');res.end(fs.readFileSync(files[name]));return;
    }
    if(req.method!=='POST' || url.pathname!=='/api' || req.headers.origin!==origin || req.headers['content-type']!=='application/json')throw Error('Invalid request');
    let body='';
    for await(const part of req){body+=part;if(body.length>8192)throw Error('Request too large');}
    const {action,params}=JSON.parse(body);
    if(!operations.includes(action))throw Error('Unknown operation');
    const result=operation(action,{...params,actor:'Local demo operator'});
    res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));
  } catch(e){res.statusCode=400;res.end(JSON.stringify({error:e.message}));}
}).listen(port,'127.0.0.1',()=>console.log('Disclosure Pack listening on '+origin));
