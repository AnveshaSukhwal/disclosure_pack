import React,{useState} from 'react';
import ForgeReconciler,{Button,DynamicTable,Heading,Label,Link,ProgressBar,Select,Stack,Text,Textfield} from '@forge/react';
import {invoke} from '@forge/bridge';

function Console() {
  const [project,setProject]=useState(''),[space,setSpace]=useState('');
  const [dest,setDest]=useState(null),[type,setType]=useState('');
  const [run,setRun]=useState(null),[id,setId]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  async function act(fn) {
    setBusy(true);setError('');
    try {await fn();} catch(e) {setError(e.message);} finally {setBusy(false);}
  }
  async function inspect() {
    const d=await invoke('targets',{project:project.trim(),space:space.trim()});
    setDest(d);
    setType((d.types.find(t=>t.name==='Disclosure Request') || d.types.find(t=>t.name==='Task') || d.types[0])?.id || '');
  }
  async function start() {
    const result=await invoke('start',{project:dest.project,space:dest.space,type});
    setRun(result);setId(result.id);
  }
  async function finish(stopAt) {
    let current=await invoke('status',{id});
    setRun(current);
    while(current.step<stopAt) {
      current=await invoke('advance',{id,step:current.step});
      setRun(current);
    }
  }
  return <Stack space="space.200">
    <Heading as="h2">Disclosure Pack · Release 2.4</Heading>
    <Text>Readiness tooling only. Counsel reviews disclosure decisions.</Text>
    <Heading as="h3">Demo destinations</Heading>
    <Label labelFor="project">Jira demo project key</Label>
    <Textfield id="project" value={project} onChange={e=>{setProject(e.target.value);setDest(null);}} />
    <Label labelFor="space">Confluence demo space key</Label>
    <Textfield id="space" value={space} onChange={e=>{setSpace(e.target.value);setDest(null);}} />
    <Button isDisabled={busy} onClick={()=>act(inspect)}>Check destinations</Button>
    {dest && <Stack space="space.100">
      <Text>Demo issue and attachments in {dest.project}. Evidence and report pages in {dest.space}.</Text>
      <Label labelFor="type">Issue type for demo issues</Label>
      <Select inputId="type" options={dest.types.map(t=>({label:t.name,value:t.id}))} value={dest.types.filter(t=>t.id===type).map(t=>({label:t.name,value:t.id}))[0]} onChange={o=>setType(o.value)} />
      <Button isDisabled={busy || !type} onClick={()=>act(start)}>Prepare new run</Button>
    </Stack>}
    <Label labelFor="run">Run ID (save to resume)</Label>
    <Textfield id="run" value={id} onChange={e=>{setId(e.target.value);setRun(null);}} />
    <Button isDisabled={busy || !id} onClick={()=>act(async()=>setRun(await invoke('status',{id})))}>Refresh status</Button>
    {run && <Stack space="space.100">
      <Heading as="h3">Release evidence</Heading>
      <ProgressBar value={run.step/9} ariaLabel="Bundle generation progress"/>
      <Text>{run.step} of 9 steps complete. {run.next==='Complete'?'Bundle ready.':'Next step: '+run.next}</Text>
      {run.evidence.length>0 && <DynamicTable
        head={{cells:[{key:'source',content:'Source ID'},{key:'disclosure',content:'Disclosure status'}]}}
        rows={run.evidence.map(row=>({key:row.id,cells:[
          {key:'source',content:row.link?<Link href={row.link}>{row.id}</Link>:row.id},
          {key:'disclosure',content:row.disclosure}
        ]}))}/>}
      {run.step<3 && <Button appearance="primary" isDisabled={busy} onClick={()=>act(()=>finish(3))}>Capture release evidence</Button>}
      {run.step>=3 && run.step<9 && <Button appearance="primary" isDisabled={busy} onClick={()=>act(()=>finish(9))}>Publish and verify bundle</Button>}
      {run.issueKey && <Link href={'/browse/'+run.issueKey}>{run.issueKey}</Link>}
      {run.reportId && <Link href={'/wiki/spaces/'+run.space+'/pages/'+run.reportId}>Confluence report</Link>}
      {run.attachments.length>0 && <Text>Attached to the Disclosure Request: {run.attachments.join(', ')}</Text>}
      {run.result?.ok && <Text>Verified both stored snapshots against the capture manifest.</Text>}
      {run.step>=3 && <Button isDisabled={busy} onClick={()=>act(async()=>{
        const result=await invoke('verify',{id});
        setRun({...run,result});
        if(!result.ok) throw new Error('Integrity check failed: '+JSON.stringify(result));
      })}>Verify held evidence again</Button>}
      {run.alert && <Text>Source deletion recorded. Held snapshot retained.</Text>}
    </Stack>}
    {error && <Text>{error}</Text>}
  </Stack>;
}
ForgeReconciler.render(<Console/>);
