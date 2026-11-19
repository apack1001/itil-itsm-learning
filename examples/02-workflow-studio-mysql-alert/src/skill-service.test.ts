import {afterEach,beforeEach,describe,expect,it} from 'vitest';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {createServer,type Server} from 'node:http';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {SkillService,freshSandbox} from '../server/skill-service';
import {skillApi} from '../server/skill-api';
import {examples,runWorkflow,parseIntent} from './engine';
import type {SkillInvocation} from './skill-types';

const root=resolve('.'),exec=promisify(execFile);
const appIntent='申请应用 lab-skill-test，使用 Node.js 模板。';
let directory:string,service:SkillService,server:Server|undefined;
beforeEach(async()=>{directory=await mkdtemp(resolve(tmpdir(),'workflow-skill-'));service=new SkillService(root,resolve(directory,'state.json'))});
afterEach(async()=>{if(server){await new Promise<void>((done,reject)=>server!.close(e=>e?reject(e):done()));server=undefined}await rm(directory,{recursive:true,force:true})});

async function startApi(){
  server=createServer(skillApi(service));await new Promise<void>(done=>server!.listen(0,'127.0.0.1',done));
  const address=server.address();if(!address||typeof address==='string')throw Error('No server address');return `http://127.0.0.1:${address.port}`;
}

describe('Skill dispatch and shared business execution',()=>{
  it('loads the actual skill definition and invokes the registered workflow with traceable results',async()=>{
    const {invocation,state}=await service.invoke({intent:appIntent,source:'cli'});
    expect(invocation.status).toBe('succeeded');expect(invocation.skill?.id).toBe('demo-service-request');expect(invocation.plan?.spec.goal).toBe('request-app');
    expect(invocation.steps.map(s=>s.stage)).toEqual(['request','match','load','plan','validate','execute']);expect(invocation.definitionSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(invocation.run?.development?.request?.status).toBe('fulfilled');expect(state.development.applications).toHaveLength(1);expect(state.run?.id).toBe(invocation.run?.id);
    expect((await service.definition('demo-service-request')).markdown).toContain('scripts/invoke.mjs');
  });
  it('matches every example to exactly one Skill and maintains the same linked state across domains',async()=>{
    for(const example of examples){const result=await service.invoke({intent:example.intent});expect(result.invocation.status,example.name).toBe('succeeded');expect(result.invocation.skill?.workflows).toContain(result.invocation.plan?.spec.goal)}
    const state=await service.snapshot();expect(state.rules).toHaveLength(2);expect(state.operations.problems).toHaveLength(1);expect(state.development.databases).toHaveLength(1);expect(state.development.deployments.at(-1)?.kind).toBe('rollback');
  });
  it('rejects unknown or mismatched Skills and unsupported requests before business writes',async()=>{
    for(const request of [{intent:appIntent,skillId:'workflow-sandbox'},{intent:appIntent,skillId:'../unknown'},{intent:'申请应用 lab-x 并访问外部接口'}]){
      const {invocation,state}=await service.invoke(request);expect(invocation.status).toBe('rejected');expect(invocation.run).toBeUndefined();expect(state.development.applications).toHaveLength(0);
    }
  });
  it('stops when the declared Skill file cannot be loaded',async()=>{
    const missing=new SkillService(directory,resolve(directory,'missing-state.json'));const result=await missing.invoke({intent:appIntent});expect(result.invocation.status).toBe('rejected');expect(result.state.development.applications).toHaveLength(0);expect(result.invocation.steps.at(-1)?.stage).toBe('load');
  });
  it('persists calls and objects so a new service instance can continue the same request lifecycle',async()=>{
    const first=await service.invoke({intent:appIntent});const restarted=new SkillService(root,service.statePath);
    const result=await restarted.invoke({intent:'为 lab-skill-test 申请 MySQL，存储 20 GiB。',skillId:'demo-service-request'});
    expect(result.invocation.status).toBe('succeeded');expect(result.state.development.requests).toHaveLength(2);expect(result.state.invocations[0].id).toBe(first.invocation.id);
    expect(JSON.parse(await readFile(service.statePath,'utf8')).development.databases).toHaveLength(1);
  });
  it('serializes concurrent requests and deduplicates an exact retry by invocation ID',async()=>{
    const request={intent:appIntent,requestId:'same-request',source:'cli' as const};
    const [a,b]=await Promise.all([service.invoke(request),service.invoke(request)]);expect(a.invocation.id).toBe(b.invocation.id);expect(b.state.revision).toBe(a.state.revision);
    const third=await service.invoke({intent:appIntent});expect(third.invocation.run?.writes).toBe(0);expect(third.state.development.applications).toHaveLength(1);expect(third.state.invocations).toHaveLength(2);
    await expect(service.invoke({...request,fault:'build-failed'})).rejects.toThrow('请求内容不一致');
  });
  it('records blocked workflow evidence and can retry after the underlying precondition is satisfied',async()=>{
    const intent='为 lab-skill-test 申请 MySQL，存储 20 GiB。';const first=await service.invoke({intent});expect(first.invocation.status).toBe('blocked');expect(first.invocation.error).toContain('申请应用');expect(first.invocation.run?.writes).toBe(0);
    await service.invoke({intent:appIntent});expect((await service.invoke({intent})).invocation.status).toBe('succeeded');
  });
  it('imports valid browser objects only into a pristine server and does not silently discard corrupt state',async()=>{
    const initial=freshSandbox();initial.run=runWorkflow(parseIntent(examples[0].intent),initial.rules);const imported=await service.importBrowser(initial);expect(imported.rules).toHaveLength(1);
    await expect(service.importBrowser(initial)).rejects.toThrow('不能覆盖');
    await writeFile(resolve(directory,'corrupt.json'),'{}');await expect(new SkillService(root,resolve(directory,'corrupt.json')).snapshot()).rejects.toThrow();
  });
  it('keeps normal errors from breaking later dispatch and resets records without reopening browser import',async()=>{
    await service.invoke({intent:appIntent,skillId:'unknown'});await service.invoke({intent:appIntent});const reset=await service.reset();expect(reset.development.applications).toHaveLength(0);expect(reset.invocations).toHaveLength(0);expect(reset.revision).toBeGreaterThan(0);
    expect((await service.invoke({intent:appIntent})).invocation.status).toBe('succeeded');
  });
  it('executes the actual Skill CLI against the API and reads the identical invocation back',async()=>{
    const url=await startApi(),script=resolve(root,'skills/workflow-sandbox/scripts/invoke.mjs');
    const {stdout}=await exec(process.execPath,[script,'--url',url,'--skill','demo-service-request','--intent',appIntent]);
    const result=JSON.parse(stdout) as {invocation:SkillInvocation};expect(result.invocation.status).toBe('succeeded');expect(result.invocation.source).toBe('cli');
    const read=await exec(process.execPath,[script,'--url',url,'--status',result.invocation.id]);expect(JSON.parse(read.stdout).run.id).toBe(result.invocation.run?.id);
    expect((await service.snapshot()).development.applications).toHaveLength(1);
    await expect(exec(process.execPath,[script,'--url',url,'--skill','workflow-sandbox','--intent',appIntent])).rejects.toMatchObject({code:2});
  });
  it('rejects cross-origin and non-JSON mutations and returns no-change snapshots without executing anything',async()=>{
    const url=await startApi();let response=await fetch(`${url}/api/skills/invoke`,{method:'POST',headers:{Origin:'https://outside.example','Content-Type':'application/json'},body:JSON.stringify({intent:appIntent})});expect(response.status).toBe(403);
    response=await fetch(`${url}/api/skills/invoke`,{method:'POST',body:JSON.stringify({intent:appIntent})});expect(response.status).toBe(400);
    response=await fetch(`${url}/api/skills/state?after=0`);expect(response.status).toBe(204);expect((await service.snapshot()).invocations).toHaveLength(0);
  });
});
