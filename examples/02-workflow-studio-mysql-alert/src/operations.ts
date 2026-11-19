import fixtures from '../materials/fixtures.json';
import infrastructure from '../materials/infrastructure.json';
import {bySubflow} from './catalog';
import type {Plan, Run, Trace} from './engine';

export type OperationsGoal = 'resources' | 'incident' | 'problem' | 'change';
export interface OperationsSpec {resourceId:string; goal:OperationsGoal}
type Topology = typeof infrastructure.topologies[number];
type Compute = typeof infrastructure.compute[number];
type Storage = typeof infrastructure.storage[number] & {usedPercent:number};
type Network = typeof infrastructure.network[number];
type Article = typeof infrastructure.knowledge[number];
export interface Finding {domain:'计算'|'存储'|'网络'; resourceId:string; symptom:string; evidence:string; ownerGroup:string}
export interface ResourceReport {topology:Topology; compute:Compute; storage:Storage; network:Network; findings:Finding[]}
export interface Proposal {resourceId:string; title:string; steps:string[]; rollback:string[]; validation:string[]; approvalRequired:true}
export interface Incident {id:string; resourceId:string; symptom:string; summary:string; status:'new'|'in_progress'|'resolved'; priority:'P2'; assignmentGroup:string|null; evidence:Finding[]}
export interface Problem {id:string; resourceId:string; symptom:string; status:'investigating'; incidentIds:string[]; rootCause:null; evidence:Finding[]}
export interface Change {id:string; resourceId:string; problemId:string; status:'draft'; approval:'pending'; proposal:Proposal}
export interface OperationsState {incidents:Incident[]; problems:Problem[]; changes:Change[]}
export interface OperationsOutput {report?:ResourceReport; incident?:Incident; problem?:Problem; change?:Change; articles?:Article[]; proposal?:Proposal}

export function freshOperations():OperationsState {
  return {
    incidents:[1,2].map(n=>({id:`INC-LAB-000${n}`,resourceId:'lab-db-01',symptom:'compute-capacity',summary:`历史 CPU 容量事件 ${n}（合成）`,status:'resolved',priority:'P2',assignmentGroup:'计算运维组',evidence:[]})),
    problems:[],changes:[],
  };
}

// Restore only this demo's object shapes. Older browser state has no operations field.
export function restoreOperations(value:unknown):OperationsState {
  if(!value||typeof value!=='object')return freshOperations();
  const state=value as OperationsState;
  const knownResource=(id:string)=>fixtures.resources.some(r=>r.id===id);
  const findings=(items:Finding[])=>Array.isArray(items)&&items.every(f=>f&&['计算','存储','网络'].includes(f.domain)&&[f.resourceId,f.symptom,f.evidence,f.ownerGroup].every(v=>typeof v==='string'));
  const strings=(items:string[])=>Array.isArray(items)&&items.every(s=>typeof s==='string');
  if(!Array.isArray(state.incidents)||!Array.isArray(state.problems)||!Array.isArray(state.changes))return freshOperations();
  if(state.incidents.some(i=>!i||typeof i.id!=='string'||!knownResource(i.resourceId)||typeof i.symptom!=='string'||typeof i.summary!=='string'||!['new','in_progress','resolved'].includes(i.status)||i.priority!=='P2'||!(i.assignmentGroup===null||typeof i.assignmentGroup==='string')||!findings(i.evidence)))return freshOperations();
  if(state.problems.some(p=>!p||typeof p.id!=='string'||!knownResource(p.resourceId)||typeof p.symptom!=='string'||p.status!=='investigating'||p.rootCause!==null||!findings(p.evidence)||!strings(p.incidentIds)||p.incidentIds.length<2||p.incidentIds.some(id=>!state.incidents.some(i=>i.id===id&&i.resourceId===p.resourceId&&i.symptom===p.symptom))))return freshOperations();
  if(state.changes.some(c=>!c||typeof c.id!=='string'||!knownResource(c.resourceId)||c.status!=='draft'||c.approval!=='pending'||!state.problems.some(p=>p.id===c.problemId&&p.resourceId===c.resourceId)||!c.proposal||c.proposal.resourceId!==c.resourceId||typeof c.proposal.title!=='string'||c.proposal.approvalRequired!==true||![c.proposal.steps,c.proposal.rollback,c.proposal.validation].every(strings)))return freshOperations();
  if([state.incidents,state.problems,state.changes].some(items=>new Set(items.map(i=>i.id)).size!==items.length))return freshOperations();
  return structuredClone(state);
}

function nextId(prefix:string,records:{id:string}[]) {
  let n=1;while(records.some(r=>r.id===`${prefix}-LAB-${String(n).padStart(4,'0')}`))n++;
  return `${prefix}-LAB-${String(n).padStart(4,'0')}`;
}

function assess(compute:Compute,storage:Storage,network:Network):Finding[] {
  const findings:Finding[]=[];
  if(compute.cpuPercent>80)findings.push({domain:'计算',resourceId:compute.id,symptom:'compute-capacity',evidence:`CPU 使用率 ${compute.cpuPercent}%，超过教学阈值 80%`,ownerGroup:compute.ownerGroup});
  if(storage.usedPercent>80)findings.push({domain:'存储',resourceId:storage.id,symptom:'storage-capacity',evidence:`存储使用率 ${storage.usedPercent}%，超过教学阈值 80%`,ownerGroup:storage.ownerGroup});
  if(network.packetLossPercent>1||network.latencyMs>50)findings.push({domain:'网络',resourceId:network.id,symptom:'network-quality',evidence:`丢包 ${network.packetLossPercent}%，延迟 ${network.latencyMs} ms`,ownerGroup:network.ownerGroup});
  return findings;
}

export function runOperations(plan:Plan,state:OperationsState,onEvent?:(run:Run)=>void):Run {
  const spec=plan.spec;if('metric' in spec||'appName' in spec)throw Error('资源与 ITSM 流程不能使用告警或研发参数。');
  const resource=fixtures.resources.find(r=>r.id===spec.resourceId)!;
  const run:Run={id:`run-${crypto.randomUUID()}`,plan:structuredClone(plan),status:'running',events:[],nodeStates:{},outcome:'',writes:0,operations:{},limits:['全部资源与工单均为本机 Demo 中的合成数据。','Incident 分派不代表服务恢复；Problem 的根因仍待确认。','Change 仅为待审批草案，未实施扩容、重启或网络变更。']};
  const result=run.operations!;
  let topology:Topology|undefined,compute:Compute|undefined,storage:Storage|undefined,network:Network|undefined;
  let incidents:Incident[]=[],incident:Incident|undefined,problem:Problem|undefined,change:Change|undefined;
  let current='',currentAction='',input:unknown={};
  const evidence=(action:string,output:unknown,status:Trace['status']='succeeded')=>{
    run.events.push({subflow:current,action,input:structuredClone(input),output:structuredClone(output),status});onEvent?.(structuredClone(run));
  };
  const primary=()=>result.report?.findings[0];
  try {
    for(const id of plan.nodes){
      current=id;run.nodeStates[id]='running';
      for(const a of bySubflow[id].actions){
        currentAction=a;input={};let output:unknown={};
        switch(a){
          case 'resource.find':input={selector:resource.id};output={resource};break;
          case 'resource.describe':input={resourceId:resource.id};output={type:resource.type,environment:resource.environment};break;
          case 'resource.normalize':input={resource};output={resourceId:resource.id};break;
          case 'infra.topology':
            input={resourceId:resource.id};topology=infrastructure.topologies.find(t=>t.resourceId===resource.id);
            if(!topology)throw Error('服务资源尚未关联基础设施，已停止。');
            output={topology};break;
          case 'compute.inspect':
            input={computeId:topology?.computeId};compute=infrastructure.compute.find(c=>c.id===topology?.computeId);
            if(!compute)throw Error('计算资源不存在，已停止。');output={compute};break;
          case 'storage.inspect':{
            input={storageId:topology?.storageId};const volume=infrastructure.storage.find(s=>s.id===topology?.storageId);
            if(!volume)throw Error('存储资源不存在，已停止。');
            storage={...volume,usedPercent:Math.round(volume.usedGiB/volume.capacityGiB*100)};output={storage};break;
          }
          case 'network.inspect':
            input={networkId:topology?.networkId};network=infrastructure.network.find(n=>n.id===topology?.networkId);
            if(!network)throw Error('网络资源不存在，已停止。');output={network};break;
          case 'infra.assess':
            input={topology,compute,storage,network};
            if(!topology||!compute||!storage||!network)throw Error('资源证据不完整，已停止。');
            result.report=structuredClone({topology,compute,storage,network,findings:assess(compute,storage,network)});
            output={report:result.report,assessment:result.report.findings};break;
          case 'incident.find':
            input={resourceId:resource.id};incidents=state.incidents.filter(i=>i.resourceId===resource.id);output={incidents};break;
          case 'incident.create':{
            const finding=primary();input={resourceId:resource.id,assessment:result.report?.findings,incidents};
            if(!finding)throw Error('没有资源异常证据，未登记 Incident。');
            incident=incidents.find(i=>i.symptom===finding.symptom&&i.status!=='resolved');const reused=!!incident;
            if(!incident){
              incident={id:nextId('INC',state.incidents),resourceId:resource.id,symptom:finding.symptom,summary:`${resource.id} · ${finding.evidence}`,status:'new',priority:'P2',assignmentGroup:null,evidence:structuredClone(result.report!.findings)};
              state.incidents.push(incident);run.writes++;
            }
            output={incident,reused};break;
          }
          case 'incident.assign':{
            const assignmentGroup=primary()?.ownerGroup;input={incidentId:incident?.id,assignmentGroup};
            if(!incident||incident.status==='resolved'||!assignmentGroup)throw Error('事件分派前置条件不满足。');
            if(incident.assignmentGroup!==assignmentGroup||incident.status!=='in_progress'){
              incident.assignmentGroup=assignmentGroup;incident.status='in_progress';run.writes++;
            }
            output={incident};break;
          }
          case 'incident.read':{
            input={incidentId:incident?.id,resourceId:resource.id,assignmentGroup:primary()?.ownerGroup};const actual=state.incidents.find(i=>i.id===incident?.id);
            if(!actual||actual.resourceId!==resource.id||actual.status!=='in_progress'||actual.assignmentGroup!==primary()?.ownerGroup)throw Error('Incident 回读与分派目标不一致。');
            result.incident=structuredClone(actual);output={incident:actual,verified:true};break;
          }
          case 'problem.find':
            input={resourceId:resource.id,symptom:primary()?.symptom};problem=state.problems.find(p=>p.resourceId===resource.id&&p.symptom===primary()?.symptom);
            output={problem:problem??null};break;
          case 'problem.create':{
            const finding=primary();const related=incidents.filter(i=>i.symptom===finding?.symptom);
            input={resourceId:resource.id,incidents:related,assessment:result.report?.findings};
            if(!finding||related.length<2)throw Error('不足两条同症状事件，未创建 Problem；请先检查事件与资源证据。');
            const reused=!!problem;const incidentIds=related.map(i=>i.id).sort();
            if(!problem){
              problem={id:nextId('PRB',state.problems),resourceId:resource.id,symptom:finding.symptom,status:'investigating',incidentIds,rootCause:null,evidence:structuredClone(result.report!.findings)};
              state.problems.push(problem);run.writes++;
            }else{
              const merged=[...new Set([...problem.incidentIds,...incidentIds])].sort();
              if(JSON.stringify(merged)!==JSON.stringify([...problem.incidentIds].sort())){problem.incidentIds=merged;run.writes++}
            }
            output={problem,reused};break;
          }
          case 'problem.read':{
            const ids=incidents.filter(i=>i.symptom===primary()?.symptom).map(i=>i.id);
            input={problemId:problem?.id,resourceId:resource.id,incidentIds:ids};const actual=state.problems.find(p=>p.id===problem?.id);
            if(!actual||actual.resourceId!==resource.id||ids.some(id=>!actual.incidentIds.includes(id)))throw Error('Problem 回读缺少事件关联。');
            result.problem=structuredClone(actual);output={problem:actual,verified:true};break;
          }
          case 'knowledge.search':
            input={symptoms:result.report?.findings.map(f=>f.symptom)};
            result.articles=structuredClone(infrastructure.knowledge.filter(k=>result.report?.findings.some(f=>f.symptom===k.symptom)));
            output={articles:result.articles};break;
          case 'operation.plan':{
            if(!result.report)throw Error('缺少资源诊断，无法生成处置方案。');
            input={assessment:result.report.findings,topology};
            const advice:Record<Finding['domain'],string>={计算:'先排查慢查询与负载；验证后评估计算规格扩容',存储:'核对数据增长与保留策略；验证后评估卷扩容',网络:'核对路由与安全策略；通过连通性测试后评估配置调整'};
            result.proposal={resourceId:resource.id,title:result.report.findings.length?`${resource.id} 资源容量与健康处置`:`${resource.id} 日常观测方案`,steps:result.report.findings.length?result.report.findings.map(f=>`${f.resourceId}：${advice[f.domain]}`):['保持资源配置，持续观测容量与健康'],rollback:['实施前记录规格、配置与备份恢复点','按获批回退方案恢复；存储扩容不可直接缩容，需验证备份恢复路径'],validation:['核对资源状态及容量指标','验证数据库读写与业务恢复，保留验证证据'],approvalRequired:true};
            output={proposal:result.proposal};break;
          }
          case 'change.find':
            input={problemId:problem?.id};
            if(!problem)throw Error('尚无关联 Problem，请先运行“Problem 关联”，再规划 Change 草案。');
            change=state.changes.find(c=>c.problemId===problem!.id);output={change:change??null};break;
          case 'change.plan':{
            input={problemId:problem?.id,proposal:result.proposal};
            if(!problem||!result.proposal)throw Error('Change 草案缺少 Problem 或资源处置方案。');
            const reused=!!change;
            if(change&&JSON.stringify(change.proposal)!==JSON.stringify(result.proposal))throw Error('已有变更草案与处置方案冲突，保留原草案，未覆盖。');
            if(!change){
              change={id:nextId('CHG',state.changes),resourceId:resource.id,problemId:problem.id,status:'draft',approval:'pending',proposal:structuredClone(result.proposal)};
              state.changes.push(change);run.writes++;
            }
            output={change,reused};break;
          }
          case 'change.read':{
            input={changeId:change?.id,problemId:problem?.id,proposal:result.proposal};const actual=state.changes.find(c=>c.id===change?.id);
            if(!actual||actual.problemId!==problem?.id||actual.status!=='draft'||actual.approval!=='pending'||JSON.stringify(actual.proposal)!==JSON.stringify(result.proposal))throw Error('Change 回读与草案目标不一致。');
            result.change=structuredClone(actual);output={change:actual,verified:true};break;
          }
          default:throw Error(`未实现的动作：${a}`);
        }
        evidence(a,output);
      }
      run.nodeStates[id]='succeeded';
    }
    run.status='succeeded';
    const outcomes:Record<OperationsGoal,string>={resources:'计算、存储、网络诊断完成',incident:run.writes?'Incident 已登记并分派，回读通过':'Incident 已复用，分派回读通过',problem:run.writes?'Problem 已关联，根因待调查':'Problem 已复用，关联回读通过',change:run.writes?'Change 草案已登记，待审批':'Change 草案已复用，仍待审批'};
    run.outcome=outcomes[spec.goal];
  }catch(error){
    run.status='blocked';run.gap=error instanceof Error?error.message:'执行停止';run.outcome='流程已停止';run.nodeStates[current]='blocked';
    evidence(currentAction,{error:run.gap},'blocked');
  }
  onEvent?.(structuredClone(run));return run;
}
