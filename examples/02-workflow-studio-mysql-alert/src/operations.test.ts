import {describe,it,expect} from 'vitest';
import {clone,examples,parseIntent,runWorkflow,validatePlan} from './engine';
import {freshOperations,restoreOperations,type OperationsGoal,type OperationsState} from './operations';
import infrastructure from '../materials/infrastructure.json';
import {actions,byAction} from './catalog';

const plan=(goal:OperationsGoal,resource='lab-db-01')=>parseIntent(examples.find(e=>e.goal===goal)!.intent.replace('lab-db-01',resource));
const run=(goal:OperationsGoal,state:OperationsState,resource='lab-db-01')=>runWorkflow(plan(goal,resource),[],'none',undefined,state);

describe('ITSM and infrastructure system collaboration',()=>{
  it('emits the declared inputs and outputs for every new system action',()=>{
    const state=freshOperations(),seen=new Set<string>();
    for(const goal of ['resources','incident','problem','change'] as const){
      for(const event of run(goal,state).events){
        const action=byAction[event.action];if(!['itsm','infrastructure'].includes(action.spoke))continue;
        seen.add(action.id);expect(event.status).toBe('succeeded');
        for(const field of Object.keys(action.inputs))expect(event.input).toHaveProperty(field);
        for(const field of Object.keys(action.outputs))expect(event.output).toHaveProperty(field);
      }
    }
    expect([...seen].sort()).toEqual(actions.filter(a=>['itsm','infrastructure'].includes(a.spoke)&&a.domain!=='Request'&&a.domain!=='MySQL').map(a=>a.id).sort());
  });
  it('diagnoses all three infrastructure domains without mutating resources or tickets',()=>{
    const state=freshOperations(),before=clone(state),resources=clone(infrastructure);
    const result=run('resources',state);
    expect(result.status).toBe('succeeded');expect(result.writes).toBe(0);expect(state).toEqual(before);expect(infrastructure).toEqual(resources);
    expect(result.operations?.report?.compute.id).toBe('lab-vm-01');expect(result.operations?.report?.storage.usedPercent).toBe(86);expect(result.operations?.report?.network.packetLossPercent).toBe(0);
    expect(result.operations?.report?.findings.map(f=>f.domain)).toEqual(['计算','存储']);expect(result.operations?.proposal?.approvalRequired).toBe(true);
  });
  it('creates and assigns a single open incident without reopening historical incidents',()=>{
    const state=freshOperations(),history=clone(state.incidents);
    const first=run('incident',state),again=run('incident',state);
    expect(first.status).toBe('succeeded');expect(first.writes).toBe(2);expect(again.writes).toBe(0);expect(state.incidents).toHaveLength(3);
    expect(state.incidents.slice(0,2)).toEqual(history);expect(again.operations?.incident).toMatchObject({id:first.operations?.incident?.id,status:'in_progress',assignmentGroup:'计算运维组'});
    expect(first.events.find(e=>e.action==='incident.create')?.output).toMatchObject({incident:{status:'new'}});
    expect(first.events.find(e=>e.action==='incident.read')?.output).toMatchObject({verified:true});
  });
  it('links recurring incidents to one problem and adds new incident references idempotently',()=>{
    const state=freshOperations();const first=run('problem',state);
    expect(first.operations?.problem?.incidentIds).toHaveLength(2);expect(first.operations?.problem?.rootCause).toBeNull();
    expect(first.operations?.articles).toHaveLength(2);run('incident',state);
    const updated=run('problem',state),again=run('problem',state);
    expect(updated.writes).toBe(1);expect(again.writes).toBe(0);expect(state.problems).toHaveLength(1);
    expect(again.operations?.problem?.incidentIds).toHaveLength(3);expect(again.operations?.problem?.status).toBe('investigating');expect(state.incidents.at(-1)?.status).toBe('in_progress');
  });
  it('requires a problem and only records a pending change draft, leaving resource configuration intact',()=>{
    const state=freshOperations(),resources=clone(infrastructure);const missing=run('change',state);
    expect(missing.status).toBe('blocked');expect(missing.gap).toContain('Problem');expect(missing.writes).toBe(0);expect(state.changes).toHaveLength(0);
    run('problem',state);const first=run('change',state),again=run('change',state);
    expect(first.status).toBe('succeeded');expect(first.writes).toBe(1);expect(again.writes).toBe(0);expect(state.changes).toHaveLength(1);
    expect(again.operations?.change).toMatchObject({problemId:state.problems[0].id,status:'draft',approval:'pending'});expect(again.operations?.proposal?.rollback.length).toBeGreaterThan(0);expect(infrastructure).toEqual(resources);
  });
  it('preserves an existing change draft when its proposal conflicts',()=>{
    const state=freshOperations();run('problem',state);run('change',state);state.changes[0].proposal.steps=['已有人工方案'];const before=clone(state);
    const result=run('change',state);expect(result.status).toBe('blocked');expect(result.gap).toContain('冲突');expect(result.writes).toBe(0);expect(state).toEqual(before);
  });
  it('does not manufacture incidents or problems for a healthy resource',()=>{
    const state=freshOperations(),before=clone(state);
    expect(run('resources',state,'lab-db-02').operations?.report?.findings).toEqual([]);
    for(const goal of ['incident','problem','change'] as const){const result=run(goal,state,'lab-db-02');expect(result.status).toBe('blocked');expect(result.writes).toBe(0)}
    expect(state).toEqual(before);
  });
  it('does not open a problem from just one matching incident',()=>{
    const state=freshOperations();state.incidents.pop();const result=run('problem',state);
    expect(result.status).toBe('blocked');expect(result.gap).toContain('不足两条');expect(state.problems).toHaveLength(0);
  });
  it.each(['登记 lab-db-01 的 Incident 并分派，然后关闭。','关联 lab-db-01 和 lab-db-02 的 Problem。','规划 lab-db-01 的 Change 草案并批准。','查看 lab-db-01 的计算、存储和网络资源并重启。','登记 lab-db-99 的 Incident 并分派。'])('rejects unsupported or mixed requests: %s',text=>expect(()=>parseIntent(text)).toThrow());
  it('rejects a tampered read-only plan and alert-only fault injection before writing',()=>{
    const p=plan('resources'),state=freshOperations(),before=clone(state);p.nodes.push('incident-delivery');expect(()=>validatePlan(p)).toThrow();
    expect(()=>runWorkflow(plan('incident'),[],'timeout',undefined,state)).toThrow('异常注入');expect(state).toEqual(before);
  });
  it('restores valid linked objects and migrates old browser state to seeded history',()=>{
    const state=freshOperations();run('incident',state);run('problem',state);run('change',state);
    expect(restoreOperations(JSON.parse(JSON.stringify(state)))).toEqual(state);expect(restoreOperations(undefined)).toEqual(freshOperations());
    const broken=clone(state);broken.changes[0].problemId='missing';expect(restoreOperations(broken)).toEqual(freshOperations());
    expect(restoreOperations({incidents:[null],problems:[],changes:[]})).toEqual(freshOperations());
  });
});
