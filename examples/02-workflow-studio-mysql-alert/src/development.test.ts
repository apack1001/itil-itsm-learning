import {describe,it,expect} from 'vitest';
import {examples,parseIntent,runWorkflow,clone,validatePlan,type Fault} from './engine';
import {freshDevelopment,restoreDevelopment,type DevelopmentState} from './development';
import {freshOperations} from './operations';
import {actions,byAction} from './catalog';

const run=(name:string,state:DevelopmentState,fault:Fault='none',appName='lab-order-api')=>runWorkflow(parseIntent(examples.find(e=>e.name===name)!.intent.replaceAll('lab-order-api',appName)),[],fault,undefined,undefined,state);
const mysql=(state:DevelopmentState,appName:string,size:number)=>runWorkflow(parseIntent(`为 ${appName} 申请 MySQL，存储 ${size} GiB。`),[],'none',undefined,undefined,state);
const bootstrap=(state:DevelopmentState,appName='lab-order-api')=>run('申请应用',state,'none',appName);
const releaseV1=(state:DevelopmentState)=>{bootstrap(state);run('构建应用',state);return run('发布应用',state)};

describe('developer lifecycle and service request delivery',()=>{
  it('fulfils an application request only after all linked workspace objects exist, then reuses them',()=>{
    const state=freshDevelopment(),first=bootstrap(state),before=clone(state),again=bootstrap(state);
    expect(first.status).toBe('succeeded');expect(first.writes).toBe(6);expect(again.writes).toBe(0);expect(state).toEqual(before);
    expect(state.requests[0]).toMatchObject({status:'fulfilled',delivery:{kind:'application',id:state.applications[0].id,verified:true}});
    expect(state.pipelines[0]).toMatchObject({appId:state.applications[0].id,repositoryId:state.repositories[0].id,environmentId:state.environments[0].id});
    const accepted=first.events.findIndex(e=>e.action==='request.complete'),read=first.events.findIndex(e=>e.action==='application.read');expect(accepted).toBeGreaterThan(read);
    expect(first.events.find(e=>e.action==='request.ensure')?.output).toMatchObject({request:{status:'submitted',delivery:null}});
  });
  it('does not complete an application request when bootstrap encounters a conflicting owner',()=>{
    const state=freshDevelopment();bootstrap(state);state.requests=[];state.applications[0].owner='another-owner';
    const result=bootstrap(state);expect(result.status).toBe('blocked');expect(state.requests[0].status).toBe('submitted');expect(state.requests[0].delivery).toBeNull();
  });
  it('delivers MySQL with a request and application binding without duplicate quota consumption',()=>{
    const state=freshDevelopment();bootstrap(state);const first=run('申请 MySQL',state),before=clone(state),again=run('申请 MySQL',state);
    expect(first.status).toBe('succeeded');expect(first.writes).toBe(3);expect(again.writes).toBe(0);expect(state).toEqual(before);
    expect(state.databases[0]).toMatchObject({appId:state.applications[0].id,requestId:state.requests[1].id,storageGiB:20,status:'ready'});
    expect(state.requests[1].delivery).toEqual({kind:'mysql',id:state.databases[0].id,verified:true});expect(again.development?.quota?.additionalStorageGiB).toBe(0);
  });
  it.each(['申请 MySQL','构建应用','发布应用','回滚应用'])('requires application context before %s',name=>{
    const state=freshDevelopment(),before=clone(state),result=run(name,state);expect(result.status).toBe('blocked');expect(result.gap).toContain('申请应用');expect(result.writes).toBe(0);expect(state).toEqual(before);
  });
  it('checks actual team storage and instance quotas before request submission or provisioning',()=>{
    const state=freshDevelopment();for(const name of ['lab-a','lab-b','lab-c'])bootstrap(state,name);
    expect(mysql(state,'lab-a',60).status).toBe('succeeded');let before=clone(state);
    expect(mysql(state,'lab-b',50).status).toBe('blocked');expect(state).toEqual(before);
    expect(mysql(state,'lab-b',20).status).toBe('succeeded');before=clone(state);
    expect(mysql(state,'lab-c',20).status).toBe('blocked');expect(state).toEqual(before);
  });
  it('stops injected quota failure and specification conflicts without changing existing resources',()=>{
    const state=freshDevelopment();bootstrap(state);let before=clone(state);
    expect(run('申请 MySQL',state,'quota-exceeded').status).toBe('blocked');expect(state).toEqual(before);
    run('申请 MySQL',state);before=clone(state);const conflict=mysql(state,'lab-order-api',30);expect(conflict.status).toBe('blocked');expect(conflict.gap).toContain('冲突');expect(state).toEqual(before);
  });
  it('retains failed CI attempts, prevents their publication, and can retry successfully',()=>{
    const state=freshDevelopment();bootstrap(state);const failed=run('构建应用',state,'build-failed');
    expect(failed.status).toBe('blocked');expect(state.builds[0].stages.map(s=>s.status)).toEqual(['passed','failed','skipped']);expect(state.artifacts).toHaveLength(0);
    expect(run('发布应用',state).status).toBe('blocked');expect(state.deployments).toHaveLength(0);
    const retry=run('构建应用',state),before=clone(state),again=run('构建应用',state);
    expect(retry.status).toBe('succeeded');expect(state.builds).toHaveLength(2);expect(state.artifacts).toHaveLength(1);expect(again.writes).toBe(0);expect(state).toEqual(before);
    expect(state.artifacts[0].buildId).toBe(state.builds[1].id);
  });
  it('publishes only the exact requested version and never borrows another application artifact',()=>{
    const state=freshDevelopment();releaseV1(state);let before=clone(state);
    expect(run('发布 v2',state).status).toBe('blocked');expect(state).toEqual(before);
    bootstrap(state,'lab-other-api');before=clone(state);
    expect(run('发布应用',state,'none','lab-other-api').status).toBe('blocked');expect(state).toEqual(before);
    run('构建应用',state,'none','lab-other-api');expect(run('发布应用',state,'none','lab-other-api').status).toBe('succeeded');
    expect(new Set(state.artifacts.map(a=>a.appId)).size).toBe(2);
  });
  it('does not activate an unhealthy first deployment and supports a successful retry',()=>{
    const state=freshDevelopment();bootstrap(state);run('构建应用',state);const failed=run('发布应用',state,'deploy-failed');
    expect(failed.status).toBe('blocked');expect(state.environments[0].activeDeploymentId).toBeNull();expect(state.deployments[0].status).toBe('failed');
    expect(run('发布应用',state).status).toBe('succeeded');expect(state.deployments).toHaveLength(2);expect(state.environments[0].activeDeploymentId).toBe(state.deployments[1].id);
  });
  it('keeps the current version on CD failure, then switches only after a healthy retry',()=>{
    const state=freshDevelopment();releaseV1(state);const previous=state.environments[0].activeDeploymentId;run('构建 v2',state);
    const failed=run('发布 v2',state,'deploy-failed');expect(failed.status).toBe('blocked');expect(state.environments[0].activeDeploymentId).toBe(previous);
    const retry=run('发布 v2',state);expect(retry.development?.deployment).toMatchObject({revision:'v2',previousDeploymentId:previous,status:'succeeded'});
    const before=clone(state);expect(run('发布 v2',state).writes).toBe(0);expect(state).toEqual(before);
  });
  it('rolls back to the previous successful artifact and does not toggle versions on repetition',()=>{
    const state=freshDevelopment();releaseV1(state);let before=clone(state);expect(run('回滚应用',state).status).toBe('blocked');expect(state).toEqual(before);
    run('构建 v2',state);run('发布 v2',state);const rollback=run('回滚应用',state);
    expect(rollback.status).toBe('succeeded');expect(rollback.development?.deployment).toMatchObject({kind:'rollback',revision:'v1',artifactId:state.artifacts[0].id});
    before=clone(state);expect(run('回滚应用',state).writes).toBe(0);expect(state).toEqual(before);
  });
  it('keeps application metadata requests from resetting the deployed version',()=>{
    const state=freshDevelopment();releaseV1(state);const before=clone(state);expect(bootstrap(state).writes).toBe(0);expect(state).toEqual(before);
  });
  it('restores the complete request/build/release graph, including failures and rollback',()=>{
    const state=freshDevelopment();bootstrap(state);run('申请 MySQL',state);run('构建应用',state,'build-failed');run('构建应用',state);run('发布应用',state);run('构建 v2',state);run('发布 v2',state,'deploy-failed');run('发布 v2',state);run('回滚应用',state);
    expect(restoreDevelopment(JSON.parse(JSON.stringify(state)))).toEqual(state);
    const broken=clone(state);broken.environments[0].activeDeploymentId=broken.deployments.find(d=>d.status==='failed')!.id;expect(restoreDevelopment(broken)).toEqual(freshDevelopment());
    expect(restoreDevelopment(undefined)).toEqual(freshDevelopment());expect(restoreDevelopment({applications:[null]})).toEqual(freshDevelopment());
  });
  it('keeps unrelated ITSM state isolated and rejects mismatched fault injection before writing',()=>{
    const state=freshDevelopment(),operations=freshOperations(),before=clone(operations),p=parseIntent(examples.find(e=>e.goal==='request-app')!.intent);
    runWorkflow(p,[],'none',undefined,operations,state);expect(operations).toEqual(before);
    const devBefore=clone(state);expect(()=>runWorkflow(p,[],'deploy-failed',undefined,operations,state)).toThrow();expect(state).toEqual(devBefore);
  });
  it.each(['申请应用 lab-order-api，使用 Node.js 模板并发布。','为 lab-order-api 申请 MySQL，存储 0 GiB。','为 lab-order-api 申请 MySQL，存储 25 GiB。','为 lab-order-api 申请 MySQL，存储 200 GiB。','构建应用 lab-order-api 的 v3。','发布应用 lab-order-api 的 v1 到生产环境。','申请应用 order-api，使用 Node.js 模板。','回滚应用 lab-order-api 到上一版本并删除。'])('rejects unsupported development requirements: %s',text=>expect(()=>parseIntent(text)).toThrow());
  it('rejects a modified plan graph and cross-domain parameters',()=>{
    const p=parseIntent(examples.find(e=>e.goal==='request-app')!.intent);p.nodes.reverse();expect(()=>validatePlan(p)).toThrow();
    const extra=parseIntent(examples.find(e=>e.goal==='build')!.intent);Object.assign(extra.spec,{threshold:80});expect(()=>validatePlan(extra)).toThrow();
  });
  it('records all declared inputs and outputs for every added action',()=>{
    const state=freshDevelopment(),seen=new Set<string>();
    for(const name of ['申请应用','申请 MySQL','构建应用','发布应用','构建 v2','发布 v2','回滚应用']){
      const result=run(name,state);expect(result.status).toBe('succeeded');
      for(const event of result.events){const action=byAction[event.action];seen.add(action.id);for(const field of Object.keys(action.inputs))expect(event.input).toHaveProperty(field);for(const field of Object.keys(action.outputs))expect(event.output).toHaveProperty(field)}
    }
    const expected=actions.filter(a=>['developer','cicd'].includes(a.spoke)||a.domain==='Request'||a.domain==='MySQL');expect([...seen].sort()).toEqual(expected.map(a=>a.id).sort());
  });
});
