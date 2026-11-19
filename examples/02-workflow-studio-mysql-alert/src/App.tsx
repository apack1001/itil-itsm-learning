import {useState,useEffect,useRef} from 'react';
import {ReactFlow,Background,Controls,MarkerType,type Node,type Edge} from '@xyflow/react';
import {Activity,Box,Database,GitBranch,Play,RotateCcw,Download,CheckCircle,AlertCircle,ArrowRight,ClipboardList,Server,Code2,Rocket} from 'lucide-react';
import {spokes,actions,byAction,subflows,bySubflow,workflows} from './catalog';
import {examples,parseIntent,runWorkflow,inspectAction,type Rule,type Run,validatePlan,type Plan,type Fault} from './engine';
import {freshOperations,restoreOperations,type OperationsState} from './operations';
import OperationsResult from './OperationsResult';
import {freshDevelopment,restoreDevelopment,type DevelopmentState} from './development';
import DevelopmentResult,{DevelopmentLedger} from './DevelopmentResult';
import SkillPanel from './SkillPanel';
import TemporalMysqlPanel from './TemporalMysqlPanel';
import skillRegistry from '../skills/registry.json';
import {getSharedState,skillRequest} from './skill-client';
import type {SandboxState,SkillInvocation} from './skill-types';
const STORE='workflow-sandbox-public-v1';
const LEGACY_BACKUP='workflow-sandbox-browser-backup-v1';
function load():{rules:Rule[];operations:OperationsState;development:DevelopmentState;run?:Run;intent?:string}{
  try{
    const raw=localStorage.getItem(STORE),v=JSON.parse(raw??'{}');
    if(raw&&v.version!==2&&Array.isArray(v.rules)&&!localStorage.getItem(LEGACY_BACKUP))localStorage.setItem(LEGACY_BACKUP,raw);
    const rules:Rule[]=Array.isArray(v.rules)&&v.rules.every((r:Rule)=>r&&typeof r.id==='string'&&['lab-db-01','lab-db-02'].includes(r.resourceId)&&['cpu','memory'].includes(r.metric)&&r.threshold>0&&r.threshold<100&&Number.isInteger(r.minutes)&&r.minutes>=1&&r.minutes<=30)?v.rules:[];
    let run:Run|undefined;
    try{if(v.run){validatePlan(v.run.plan);if(Array.isArray(v.run.events)&&v.run.events.every((e:{action:string})=>e&&byAction[e.action])&&Array.isArray(v.run.limits)&&v.run.nodeStates)run=v.run}}catch{/* Ignore an obsolete run while preserving valid objects. */}
    return {rules,operations:restoreOperations(v.operations),development:restoreDevelopment(v.development),run,intent:typeof v.intent==='string'?v.intent:undefined};
  }catch{return{rules:[],operations:freshOperations(),development:freshDevelopment()}}
}
function saveSnapshot(state:SandboxState){try{localStorage.setItem(STORE,JSON.stringify(state))}catch{/* Shared state remains persisted by the local Skill API. */}}
function Json({value}:{value:unknown}){return <pre>{JSON.stringify(value,null,2)}</pre>}
function Chart({samples}:{samples:number[]}){return <svg viewBox="0 0 600 155" role="img" aria-label="合成指标趋势"><line x1="12" y1="140" x2="590" y2="140" stroke="#d0e4dc"/><line x1="12" y1="36" x2="590" y2="36" stroke="#e8cba5" strokeDasharray="5 4"/><polyline fill="none" stroke="#267c62" strokeWidth="3" points={samples.map((v,i)=>`${12+i*578/(samples.length-1)},${140-v*1.3}`).join(' ')}/><text x="12" y="17" fill="#667c72" fontSize="11">100% · 合成数据</text></svg>}
type Selection={type:'spoke'|'action'|'subflow';id:string};
export default function App(){
  const [initial]=useState(load),[rules,setRules]=useState<Rule[]>(initial.rules),[operations,setOperations]=useState<OperationsState>(initial.operations),[development,setDevelopment]=useState<DevelopmentState>(initial.development),[run,setRun]=useState<Run|undefined>(initial.run);
  const [intent,setIntent]=useState(initial.intent??examples[0].intent),[plan,setPlan]=useState<Plan|undefined>(initial.run?.plan),[fault,setFault]=useState<Fault>('none');
  const [tab,setTab]=useState('workbench'),[selection,setSelection]=useState<Selection>({type:'spoke',id:'inventory'}),[trial,setTrial]=useState<unknown>(),[error,setError]=useState(''),[busy,setBusy]=useState(false),[checks,setChecks]=useState<{name:string;passed:boolean}[]>([]);
  const [skillId,setSkillId]=useState('auto'),[invocations,setInvocations]=useState<SkillInvocation[]>([]),[connected,setConnected]=useState(false),[serviceError,setServiceError]=useState(''),[temporalEnabled,setTemporalEnabled]=useState(false);
  const revision=useRef(-1),dirty=useRef(false);
  function acceptShared(next:SandboxState){
    if(next.revision<revision.current)return;
    revision.current=next.revision;setRules(next.rules);setOperations(next.operations);setDevelopment(next.development);setRun(next.run);setPlan(next.run?.plan??next.invocations.at(-1)?.plan);setInvocations(next.invocations);setTemporalEnabled(!!next.temporalEnabled);
    setError(next.invocations.at(-1)?.status==='rejected'?(next.invocations.at(-1)?.error??'Skill 未执行。'):'');
    if(!dirty.current)setIntent(next.intent??examples[0].intent);
    saveSnapshot(next);setConnected(true);setServiceError('');
  }
  useEffect(()=>{
    let stopped=false,fetching=false,first=true;
    async function sync(){
      if(fetching)return;fetching=true;
      try{
        let next=await getSharedState(revision.current);
        const hasLegacy=initial.rules.length||initial.operations.incidents.length>2||initial.operations.problems.length||initial.operations.changes.length||initial.development.applications.length||initial.run;
        if(first&&next?.revision===0&&hasLegacy){
          try{next=await skillRequest<SandboxState>('/import',initial)}catch{next=await getSharedState()}
        }
        first=false;
        if(!stopped){if(next)acceptShared(next);else{setConnected(true);setServiceError('')}}
      }catch(e){if(!stopped){setConnected(false);setServiceError(e instanceof Error?e.message:'Skill API 连接失败。')}}finally{fetching=false}
    }
    void sync();const interval=setInterval(()=>void sync(),1200);
    return()=>{stopped=true;clearInterval(interval)};
  },[initial]);
  const select=(type:Selection['type'],id:string)=>{setSelection({type,id});setTrial(undefined)};
  async function execute(){
    setError('');setBusy(true);
    try{
      const result=await skillRequest<{state:SandboxState;invocation:SkillInvocation}>('/invoke',{intent,skillId,fault,source:'workbench',requestId:`skill-${crypto.randomUUID()}`});
      dirty.current=false;acceptShared(result.state);
      if(result.invocation.status==='rejected')setError(result.invocation.error??'Skill 未执行。');
    }catch(e){setError(e instanceof Error?e.message:'Skill 调用失败')}finally{setBusy(false)}
  }
  async function reset(){
    setBusy(true);setError('');
    try{const next=await skillRequest<SandboxState>('/reset',{});dirty.current=false;acceptShared(next);setTrial(undefined);setFault('none');setSkillId('auto')}
    catch(e){setError(String(e))}finally{setBusy(false)}
  }
  function validate(){
    const p=parseIntent(examples[0].intent),r:Rule[]=[];const first=runWorkflow(p,r),again=runWorkflow(p,r);
    const empty:Rule[]=[];const noData=runWorkflow(p,empty,'no-data');const timed:Rule[]=[];const timeout=runWorkflow(p,timed,'timeout');
    const conflict=runWorkflow(parseIntent(examples[0].intent.replace('80%','83%')),r);const before=r.length;const inspect=runWorkflow(parseIntent(examples[2].intent),r);
    const state=freshOperations();
    const op=(goal:string,store=state)=>runWorkflow(parseIntent(examples.find(e=>e.goal===goal)!.intent),[],'none',undefined,store);
    const resources=op('resources');op('incident');const incident=op('incident');op('problem');const problem=op('problem');op('change');const change=op('change');const missing=op('change',freshOperations());
    const dev=freshDevelopment();
    const devRun=(name:string,condition:Fault='none',store=dev)=>runWorkflow(parseIntent(examples.find(e=>e.name===name)!.intent),[],condition,undefined,undefined,store);
    devRun('申请应用');const appAgain=devRun('申请应用');devRun('申请 MySQL');const dbAgain=devRun('申请 MySQL');
    const failedBuild=devRun('构建应用','build-failed');const noArtifact=dev.artifacts.length===0;devRun('构建应用');devRun('发布应用');
    devRun('构建 v2');const previous=dev.environments[0].activeDeploymentId;const failedRelease=devRun('发布 v2','deploy-failed');const retained=dev.environments[0].activeDeploymentId===previous;
    devRun('发布 v2');const rollback=devRun('回滚应用');const rollbackAgain=devRun('回滚应用');
    setChecks([{name:'首次创建并配置回读',passed:first.status==='succeeded'&&first.writes===1},{name:'重复意图复用相同规则',passed:again.writes===0&&r.length===1},{name:'内存与面板组合',passed:!!runWorkflow(parseIntent(examples[1].intent),[]).dashboard},{name:'只读检查无写入',passed:inspect.writes===0&&r.length===before},{name:'无数据停止写入',passed:noData.status==='blocked'&&empty.length===0},{name:'超时后回查且无重复创建',passed:timeout.status==='succeeded'&&timed.length===1&&timeout.events.some(e=>e.status==='recovered')},{name:'冲突保留原配置',passed:conflict.status==='blocked'&&r[0].threshold===80},{name:'计算、存储、网络联合诊断只读',passed:resources.status==='succeeded'&&resources.writes===0&&!!resources.operations?.report?.network},{name:'重复 Incident 复用且保持处理中',passed:incident.writes===0&&state.incidents.length===3&&incident.operations?.incident?.status==='in_progress'},{name:'Problem 关联事件且根因待确认',passed:problem.writes===0&&problem.operations?.problem?.incidentIds.length===3&&problem.operations.problem.rootCause===null},{name:'Change 草案复用且保持待审批',passed:change.writes===0&&state.changes.length===1&&change.operations?.change?.approval==='pending'},{name:'缺少 Problem 时停止 Change 登记',passed:missing.status==='blocked'&&missing.writes===0},{name:'应用工作空间与申请重复执行复用',passed:appAgain.status==='succeeded'&&appAgain.writes===0&&dev.applications.length===1},{name:'MySQL 申请履约且不重复占用配额',passed:dbAgain.status==='succeeded'&&dbAgain.writes===0&&dev.databases.length===1},{name:'CI 门禁失败不生成制品',passed:failedBuild.status==='blocked'&&noArtifact},{name:'发布失败保留原运行版本',passed:failedRelease.status==='blocked'&&retained},{name:'回滚恢复上一版本且不重复切换',passed:rollback.development?.deployment?.revision==='v1'&&rollbackAgain.writes===0}]);
  }
  function download(){if(!run)return;const url=URL.createObjectURL(new Blob([JSON.stringify(run,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='synthetic-run.json';a.click();URL.revokeObjectURL(url)}
  const persistent=invocations.filter(i=>i.mysql);
  const databaseCount=new Set([...development.databases.map(d=>d.id),...persistent.flatMap(i=>i.mysql?.database?[i.mysql.database.id]:[])]).size;
  const steps=plan?.nodes??workflows[0].nodes;
  const nodes:Node[]=steps.map((id,i)=>({id,position:{x:i%3*235,y:Math.floor(i/3)*150},data:{label:<div><small>SUBFLOW · {i+1}</small><strong>{bySubflow[id].name}</strong><span>{bySubflow[id].actions.length} Actions · {run?.nodeStates[id]??'待执行'}</span></div>},style:{width:210,borderColor:run?.nodeStates[id]==='blocked'?'#d58b65':run?.nodeStates[id]==='succeeded'?'#58967b':'#d5e1db',background:selection.type==='subflow'&&selection.id===id?'#e6f3e9':'#fff'}}));
  const edges:Edge[]=steps.slice(1).map((id,i)=>({id:`e-${i}`,source:steps[i],target:id,markerEnd:{type:MarkerType.ArrowClosed},label:id==='deliver'?'缺失时写入':id==='verify'?'创建 / 复用后验收':undefined,style:{stroke:'#88aa98'}}));
  const spoke=selection.type==='spoke'?spokes.find(s=>s.id===selection.id):undefined,action=selection.type==='action'?byAction[selection.id]:undefined,subflow=selection.type==='subflow'?bySubflow[selection.id]:undefined;
  const visible=run?.events.filter(e=>selection.type==='action'?e.action===selection.id:selection.type==='subflow'?e.subflow===selection.id:byAction[e.action]?.spoke===selection.id)??[];
  return <div className="shell">
    <header><div className="logo"><GitBranch size={25}/><div><strong>Workflow Lab</strong><small>从意图到可验收的流程</small></div></div><div className="header-right"><span className="pill">本地合成沙盒</span><span className="pill light">离线规划</span><button className="quiet" onClick={reset} disabled={busy||!connected}><RotateCcw size={14}/>重置演示</button></div></header>
    <nav aria-label="工作台导航">{[['workbench','意图工作台'],['collection','Workflow 集合'],['coverage','覆盖与断点']].map(([id,label])=><button key={id} className={tab===id?'active':''} onClick={()=>setTab(id)}>{label}</button>)}</nav>
    <section className="intro"><div><p className="eyebrow">OPERATIONAL WORKFLOW · SYNTHETIC EXAMPLE</p><h1>一个意图，一条完整流程</h1><p>从申请应用与 MySQL，到 CI 构建、制品、CD 发布与回滚；通过系统工具包连接研发交付、ITSM 与资源运维。</p></div><div className="counts">{[[skillRegistry.length,'Skills'],[spokes.length,'Spokes'],[actions.length,'Actions'],[subflows.length,'Subflows']].map(([n,label])=><div key={label}><b>{n}</b><span>{label}</span></div>)}</div></section>
    {tab==='workbench'&&<>
      <section className="intent-panel"><label htmlFor="intent">描述你的演示目标</label><textarea id="intent" value={intent} onChange={e=>{dirty.current=true;setIntent(e.target.value)}} disabled={busy}/><div className="example-groups">{[{name:"告警与观测",items:examples.slice(0,4)},{name:"ITSM 与运维",items:examples.slice(4,8)},{name:"研发与交付",items:examples.slice(8)}].map(group=><div className="example-group" key={group.name}><span>{group.name}</span><div className="examples">{group.items.map(e=><button key={e.name} disabled={busy} onClick={()=>{dirty.current=true;setIntent(e.intent);setSkillId('auto');setFault('none');setError('')}}>{e.name}</button>)}</div></div>)}</div><div className="intent-bottom"><label>演示条件 <select aria-label="演示条件" value={fault} onChange={e=>setFault(e.target.value as Fault)} disabled={busy}><option value="none">正常路径</option><option value="no-data">无数据</option><option value="timeout">写入响应丢失</option><option value="conflict">配置冲突</option><option value="quota-exceeded">MySQL 配额不足</option><option value="build-failed">CI 测试失败</option><option value="deploy-failed">发布健康检查失败</option></select></label><span>先申请应用，再申请 MySQL、构建与发布；异常条件需匹配场景</span><button className="primary" onClick={execute} disabled={busy||!connected}><Play size={15}/>{busy?'Skill 执行中…':'调用 Skill 并执行'}</button></div>{error&&<p role="alert" className="error">{error}</p>}{serviceError&&<p role="alert" className="error">{serviceError}</p>}</section>
      <SkillPanel intent={intent} skillId={skillId} onSkillChange={setSkillId} invocations={invocations} connected={connected}/>
      {temporalEnabled&&<TemporalMysqlPanel invocations={invocations} onState={acceptShared}/>}
      <div className="workspace"><div className="main-column"><section className="panel"><div className="section-title"><div><span className="eyebrow">SPOKE → ACTION</span><h2>系统能力包</h2></div><span className="muted">点击查看契约</span></div><div className="spokes">{spokes.map(s=><button key={s.id} className={`spoke ${['itsm','infrastructure','developer','cicd'].includes(s.id)?'domain-system':''} ${selection.id===s.id?'selected':''}`} aria-label={`打开 ${s.name} Spoke`} onClick={()=>select('spoke',s.id)}>{s.id==='inventory'?<Database/>:s.id==='monitoring'?<Activity/>:s.id==='itsm'?<ClipboardList/>:s.id==='infrastructure'?<Server/>:s.id==='developer'?<Code2/>:s.id==='cicd'?<Rocket/>:<Box/>}<b>{s.name}</b><p className="spoke-domains">{s.domains.join(' · ')}</p><span>{actions.filter(a=>a.spoke===s.id).length} Actions</span><small>{s.connection}</small></button>)}</div></section>
      {!invocations.at(-1)?.mysql&&<section className="panel"><div className="section-title"><div><span className="eyebrow">WORKFLOW → SUBFLOW</span><h2>{plan?`${workflows.find(w=>w.id===plan.spec.goal)?.name} · ${plan.strategy==='compose'?'组合共享子流程':'复用已有流程'}`:'配置告警 · 共享子流程'}</h2></div><span className="pill light">{steps.length} 步</span></div><div className="canvas" aria-label="业务流程图"><ReactFlow key={steps.join('-')} nodes={nodes} edges={edges} nodesDraggable={false} nodesConnectable={false} onNodeClick={(_,node)=>select('subflow',node.id)} fitView fitViewOptions={{padding:0.12}} minZoom={0.4} maxZoom={1.5}><Background gap={22} color="#dfebe4"/><Controls showInteractive={false}/></ReactFlow></div><div className="flow-shortcuts">{steps.map(id=><button key={id} aria-label={`查看子流程 ${bySubflow[id].name}`} onClick={()=>select('subflow',id)}>{bySubflow[id].name}<ArrowRight size={11}/></button>)}</div></section>}
      <section className="panel result" aria-label="执行结果"><div className="section-title"><h2>执行结果</h2><span className="pill light">{rules.length} 条模拟规则</span></div><div className="object-counts"><span>{operations.incidents.filter(i=>i.status!=='resolved').length} 条开放 Incident</span><span>{operations.problems.length} 条 Problem</span><span>{operations.changes.length} 条 Change</span><span>{development.requests.length+persistent.length} 条 Request</span><span>{development.applications.length} 个应用</span><span>{databaseCount} 个 MySQL</span><small>含 {operations.incidents.filter(i=>i.status==='resolved').length} 条历史事件，用于重复问题调查</small></div>{run?<><h3 className={run.status==='blocked'?'warning':'success'}>{run.status==='blocked'?<AlertCircle size={18}/>:<CheckCircle size={18}/>} {run.outcome}</h3>{run.gap&&<p role="alert" className="error">{run.gap}</p>}<p>{run.events.length} 条 Action 记录 · 本次写入 {run.writes} 次</p>{run.rule&&<Json value={run.rule}/>}{run.operations&&<OperationsResult value={run.operations}/>}{run.development&&<DevelopmentResult value={run.development}/>}<ul className="limits">{run.limits.map(l=><li key={l}>{l}</li>)}</ul><button onClick={download}><Download size={14}/>下载合成执行记录</button>{run.dashboard&&<div className="chart"><h3>{run.dashboard.title} · 本地面板</h3><Chart samples={run.dashboard.samples}/></div>}</>:<p className="empty">{invocations.at(-1)?.mysql?'本次申请的进度、交付对象与验收证据见上方“MySQL 持久申请”。':'可从“申请应用 → 申请 MySQL → 构建应用 → 发布应用”开始；构建并发布 v2 后，可体验回滚。'}</p>}<DevelopmentLedger state={development}/></section></div>
      <aside className="panel inspector" aria-label="契约与执行详情"><span className="eyebrow">INSPECTOR · {selection.type.toUpperCase()}</span><h2>{spoke?.name??action?.name??subflow?.name}</h2>
        {selection.type==='spoke'&&spoke&&<><p>{spoke.description}</p><div className="meta-row"><span>系统</span><span>{spoke.system}</span></div><div className="meta-row"><span>职责</span><span>{spoke.owns}</span></div><div className="meta-row"><span>连接</span><code>{spoke.connection}</code></div>{[...new Set(actions.filter(a=>a.spoke===spoke.id).map(a=>a.domain??'可复用 Actions'))].map(domain=><section key={domain}><h3>{domain}</h3>{actions.filter(a=>a.spoke===spoke.id&&(a.domain??'可复用 Actions')===domain).map(a=><button className="action-row" key={a.id} aria-label={`查看动作 ${a.name}`} onClick={()=>select('action',a.id)}><span>{a.name}<small>{a.id}</small></span><span className="pill light">{a.write?'写入':'只读'}</span></button>)}</section>)}</>}
        {selection.type==='action'&&action&&<><p><code>{action.id}</code> · {spokes.find(s=>s.id===action.spoke)?.name}</p><h3>输入契约</h3><Json value={action.inputs}/><h3>输出契约</h3><Json value={action.outputs}/>{action.condition&&<p>{action.condition}</p>}<button disabled={action.write} onClick={()=>{try{setTrial(inspectAction(action.id))}catch(e){setTrial({error:String(e)})}}}><Play size={13}/>{action.write?'通过 Workflow 执行写入':'试运行只读 Action'}</button>{trial!==undefined&&<Json value={trial}/>}</>}
        {selection.type==='subflow'&&subflow&&<><p>{subflow.description}</p><div className="contract"><small>输入</small><p>{subflow.inputs.join(' · ')}</p><small>输出</small><p>{subflow.outputs.join(' · ')}</p></div>{subflow.actions.map((id,i)=><button className="action-row" key={id} onClick={()=>select('action',id)}><span><small>STEP {i+1} · {byAction[id].spoke}</small>{byAction[id].name}</span><ArrowRight size={14}/></button>)}</>}
        <h3>本次执行证据 <span className="muted">{visible.length}</span></h3>{visible.length?visible.map((e,i)=><details key={i}><summary>{byAction[e.action]?.name} · {e.status}</summary><Json value={{input:e.input,output:e.output}}/></details>):<p className="empty">执行后显示此处的输入、输出与状态。</p>}
      </aside></div></>}
    {tab==='collection'&&<section className="panel"><div className="section-title"><h2>可复用 Workflow 集合</h2><span className="pill">离线定义</span></div><p>服务申请交付应用与资源，CI/CD 串起构建、制品、发布与回滚。ITSM 工单、资源状态和研发交付记录各自回读验收。</p><div className="collection">{workflows.map(w=><article key={w.id}><GitBranch/><h3>{w.name}</h3><p>{w.description}</p><ol>{w.nodes.map(n=><li key={n}>{bySubflow[n].name}</li>)}</ol><button onClick={()=>{setTab('workbench');dirty.current=true;setIntent(examples.find(e=>e.goal===w.id)!.intent);setSkillId('auto');setFault('none')}}>使用此流程<ArrowRight size={14}/></button></article>)}</div><h3>共享子流程</h3><div className="chips">{subflows.map(s=><button key={s.id} onClick={()=>{setTab('workbench');select('subflow',s.id)}}>{s.name} · {s.actions.length} Actions</button>)}</div></section>}
    {tab==='coverage'&&<section className="panel"><div className="section-title"><h2>覆盖与断点</h2><button className="primary" onClick={validate}>运行隔离验证</button></div><p>使用独立内存规则集、ITSM 工单集与研发交付台账，不改变工作台中的配置。统计只描述这些合成用例。</p>{checks.length>0&&<h3>{checks.filter(c=>c.passed).length} / {checks.length} 项行为验证通过</h3>}{checks.map(c=><div className="check" key={c.name}><CheckCircle color={c.passed?'#318061':'#ba673b'}/>{c.name}<b>{c.passed?'通过':'失败'}</b></div>)}<h3>未实现范围</h3><p>实时模型规划、真实系统适配、持续求值、通知送达、远程多用户鉴权与生产高可用。MySQL 的中断恢复由 Temporal 集成验证；下方隔离验证仍使用原内存引擎。</p></section>}
    <footer>教学样例 · MySQL 支持 Temporal 持久执行 · 交付与观测使用合成适配器</footer>
  </div>;
}
