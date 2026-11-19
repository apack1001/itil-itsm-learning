import {useState} from 'react';
import {BookOpen,ArrowRight,CheckCircle,AlertCircle,Terminal,Clock} from 'lucide-react';
import registry from '../skills/registry.json';
import {parseIntent} from './engine';
import {workflows} from './catalog';
import {skillRequest} from './skill-client';
import type {SkillInvocation,SkillStep} from './skill-types';

export default function SkillPanel({intent,skillId,onSkillChange,invocations,connected}:{intent:string;skillId:string;onSkillChange:(id:string)=>void;invocations:SkillInvocation[];connected:boolean}){
  const [definition,setDefinition]=useState<{id:string;markdown:string}|undefined>(),[error,setError]=useState('');
  let goal:string|undefined;try{goal=parseIntent(intent).spec.goal}catch{/* Preview only; the service is authoritative. */}
  const candidate=registry.find(s=>skillId==='auto'?s.workflows.includes(goal??''):s.id===skillId);
  const invocation=invocations.at(-1);
  const labels:Record<SkillStep['stage'],string>={request:'接收请求',match:'匹配 Skill',load:'加载 SKILL.md',plan:'绑定 Workflow',validate:'校验执行条件',execute:'执行与验收'};
  const command=`npm run skill -- --skill ${candidate?.id??'auto'} --intent '${intent.replaceAll("'","'\\''")}'`;
  async function inspect(id:string){try{setError('');const value=await skillRequest<{markdown:string}>(`/definition?id=${encodeURIComponent(id)}`);setDefinition({id,markdown:value.markdown})}catch(e){setError(String(e))}}
  return <section className="panel skill-panel" aria-label="Skill 调用链">
    <div className="section-title"><div><span className="eyebrow">USER REQUEST → SKILL → WORKFLOW</span><h2>Skill 调用入口</h2></div><span className="pill light">{connected?'本地 Skill API 已连接':'连接 Skill API…'}</span></div>
    <p className="skill-intro">页面按离线规则选择 Skill，加载定义后调用注册的 Workflow。Agent 可运行 Skill 脚本调用同一入口，结果会自动同步到这里。</p>
    <div className="skill-choice"><label>执行 Skill <select aria-label="执行 Skill" value={skillId} onChange={e=>onSkillChange(e.target.value)}><option value="auto">自动匹配（离线规则）</option>{registry.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>{candidate&&<button onClick={()=>inspect(candidate.id)} disabled={!connected}><BookOpen size={14}/>查看 SKILL.md</button>}</div>
    <div className="skill-route"><div><small>当前请求的 Skill</small><strong>{candidate?.name??'等待可识别的请求'}</strong><code>{candidate?.id??'—'}</code></div><ArrowRight size={20}/><div><small>目标业务流程</small><strong>{workflows.find(w=>w.id===goal)?.name??'等待匹配'}</strong><code>{goal??'—'}</code></div></div>
    <details className="skill-command"><summary><Terminal size={13}/> 从 Skill 脚本触发同一业务流程</summary><p>在 Demo 项目目录执行；这条命令会调用业务流程并更新本页面。</p><pre>{command}</pre></details>
    {error&&<p className="error">{error}</p>}
    {definition&&<details key={definition.id} open className="skill-definition"><summary>{definition.id} / SKILL.md</summary><pre>{definition.markdown}</pre></details>}
    {invocation?<div className="skill-invocation" aria-label="最近 Skill 调用"><div className="section-title"><h3>最近一次调用</h3><span className="pill">{invocation.source==='cli'?'Skill 脚本（CLI）':'工作台入口'}</span></div><p><code>{invocation.id}</code> · {invocation.status}</p><p>{invocation.skill?.id??'未匹配'} → <b>{invocation.plan?.spec.goal??'未生成计划'}</b>{invocation.run&&<> → <code>{invocation.run.id}</code></>}</p><div className="skill-steps">{invocation.steps.map((step,i)=><div className={step.status} key={i}>{step.status==='succeeded'?<CheckCircle size={16}/>:step.status==='running'?<Clock size={16}/>:<AlertCircle size={16}/>}<div><b>{labels[step.stage]}</b><p>{step.detail}</p></div></div>)}</div>{invocation.definitionSha256&&<small className="skill-fingerprint">SKILL.md SHA-256：{invocation.definitionSha256}</small>}</div>:<p className="empty">通过上方按钮或 Skill 脚本发起调用后，显示 Skill 加载、Workflow 调度与执行证据。</p>}
    {invocations.length>1&&<details><summary>调用历史 · 最近 {invocations.length} 条</summary>{[...invocations].reverse().slice(0,10).map(item=><details key={item.id}><summary>{item.skill?.name??'未匹配请求'} · {item.status} · {item.source} · {item.id.slice(-8)}</summary><pre>{JSON.stringify(item,null,2)}</pre></details>)}</details>}
  </section>;
}
