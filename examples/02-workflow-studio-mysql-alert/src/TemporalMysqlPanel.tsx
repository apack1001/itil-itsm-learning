import {useState} from 'react';
import {CheckCircle,Clock,Database,GitBranch,ShieldCheck,AlertCircle} from 'lucide-react';
import type {SandboxState,SkillInvocation} from './skill-types';
import {MYSQL_PHASE_LABELS,MYSQL_TERMINAL,type MysqlPhase} from './mysql-types';
import {skillRequest} from './skill-client';
const stages:{id:MysqlPhase;title:string}[]=[{id:'validating',title:'应用与配额校验'},{id:'waiting_approval',title:'人工审批'},{id:'provisioning',title:'幂等提交交付'},{id:'waiting_delivery',title:'等待平台交付'},{id:'verifying',title:'资源回读'},{id:'waiting_verification',title:'观测验收'},{id:'fulfilled',title:'申请履约'}];
export default function TemporalMysqlPanel({invocations,onState}:{invocations:SkillInvocation[];onState:(state:SandboxState)=>void}){
  const calls=invocations.filter(i=>i.mysql),[selected,setSelected]=useState(''),[comment,setComment]=useState('本次 sandbox 演示申请已核对。'),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const invocation=calls.find(i=>i.id===selected)??calls.at(-1),view=invocation?.mysql;
  async function action(path:string,extra:Record<string,string>={}){if(!invocation)return;setBusy(true);setError('');try{const value=await skillRequest<{state:SandboxState}>(path,{id:invocation.id,...extra});onState(value.state)}catch(e){setError(e instanceof Error?e.message:String(e))}finally{setBusy(false)}}
  const terminal=view&&MYSQL_TERMINAL.includes(view.phase);
  return <section className="panel temporal-panel" aria-label="Temporal MySQL 持久流程">
    <div className="section-title"><div><span className="eyebrow">SKILL → TEMPORAL → ACTION WORKERS</span><h2><GitBranch size={20}/> MySQL 持久申请</h2></div><span className="pill">真实 Temporal · 合成交付</span></div>
    <p>审批、交付等待与恢复由 Temporal 驱动；数据库与观测结果使用本地 Demo 适配器，尚未调用真实云平台或 DataFox。</p>
    {!view||!invocation?<p className="empty">先申请应用，再通过 Skill 发起 MySQL 申请。受理后会停在审批步骤，批准后继续交付。</p>:<>
      <div className="temporal-picker"><label>持久申请 <select aria-label="选择持久申请" value={invocation.id} onChange={e=>{setSelected(e.target.value);setError('')}}>{[...calls].reverse().map(i=><option key={i.id} value={i.id}>{i.mysql!.spec.appName} · {MYSQL_PHASE_LABELS[i.mysql!.phase]} · {i.id}</option>)}</select></label><strong className={view.phase==='fulfilled'?'success':['failed','denied'].includes(view.phase)?'warning':''}>{MYSQL_PHASE_LABELS[view.phase]}</strong></div>
      <dl className="temporal-facts"><div><dt>申请规格</dt><dd>{view.spec.appName} · sandbox · 2 核 / 4 GiB / {view.spec.storageGiB} GiB</dd></div><div><dt>调用 / 申请</dt><dd><code>{invocation.id}</code><br/><code>{view.requestId}</code></dd></div><div><dt>Temporal Workflow / Run</dt><dd><code>{view.workflowId}</code><br/><code>{view.runId??'等待 Temporal 接受运行'}</code></dd></div></dl>
      {view.transportError&&<p className="error" role="alert">{view.transportError}</p>}
      <ol className="temporal-stages">{stages.map(stage=>{const reached=view.events.some(e=>e.key===stage.id)||(view.phase==='fulfilled');const active=view.phase===stage.id&&!terminal;return <li key={stage.id} className={active?'active':reached?'done':''}>{reached&&!active?<CheckCircle size={16}/>:<Clock size={16}/>}<span>{stage.title}</span>{active&&<small>当前</small>}</li>})}</ol>
      {view.phase==='waiting_approval'&&!view.approval&&<div className="temporal-approval" aria-label="MySQL 审批"><h3><ShieldCheck size={17}/> 演示人工审批</h3><p>本机演示身份：demo-approver。批准只影响此申请；没有生产身份认证或真实资源权限。</p><label>审批说明 <input aria-label="审批说明" maxLength={500} value={comment} onChange={e=>setComment(e.target.value)}/></label><div className="temporal-actions"><button className="primary" disabled={busy||!comment.trim()} onClick={()=>void action('/mysql/decision',{decision:'approve',comment})}>批准申请</button><button disabled={busy||!comment.trim()} onClick={()=>void action('/mysql/decision',{decision:'deny',comment})}>拒绝申请</button></div></div>}
      {view.approval&&<p className="temporal-approval-receipt">审批：{view.approval.decision==='approve'?'已批准':'已拒绝'} · {view.approval.actor} · {view.approval.comment} · {new Date(view.approval.at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})}</p>}
      {view.phase==='waiting_verification'&&!view.evidence?.complete&&<div className="temporal-actions"><span>资源已交付，观测证据不足，尚未履约。</span><button disabled={busy} onClick={()=>void action('/mysql/evidence')}>补充模拟观测数据</button></div>}
      {(error||view.error)&&<p role="alert" className="error">{error||view.error}</p>}
      <div className="temporal-results"><div><h3><Database size={17}/> 平台交付回读</h3>{view.database?<dl><dt>实例</dt><dd>{view.database.id}</dd><dt>规格与状态</dt><dd>{view.database.storageGiB} GiB · {view.database.status}</dd><dt>合成端点</dt><dd>{view.database.endpoint}</dd></dl>:<p>{view.jobId?'任务 '+view.jobId+' 尚未完成回读。':'尚未交付资源。'}</p>}</div><div><h3>{view.evidence?.complete?<CheckCircle size={17}/>:<AlertCircle size={17}/>} 验收证据</h3>{view.evidence?<><p>{view.evidence.complete?'证据完整':'证据不足'} · {view.evidence.source} · 合成数据</p><p>{view.evidence.reason??view.evidence.checks.map(c=>c.name).join('；')}</p><small>{view.evidence.window.from} → {view.evidence.window.to}</small></>:<p>平台就绪后执行验收；no_data 不等于健康。</p>}</div></div>
      <details className="temporal-audit" open><summary>持久审计记录 · {view.events.length} 条</summary><ol>{view.events.map(event=><li key={event.key}><time>{new Date(event.at).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false})}</time><span>{event.detail}</span></li>)}</ol></details>
      <p className="muted">{terminal?'申请已到达终态；重复查询或重发同一调用 ID 不重新交付。':'可关闭页面或停止 Worker；重启相同状态目录和任务队列后继续。'} 业务幂等记录与 Temporal 历史分别持久化。</p>
    </>}
  </section>;
}
