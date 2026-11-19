import {Server,HardDrive,Network,Link2,FileText} from 'lucide-react';
import type {OperationsOutput} from './operations';

export default function OperationsResult({value}:{value:OperationsOutput}) {
  const {report,incident,problem,change,articles,proposal}=value;
  return <div className="operations-result">
    {report&&<>
      <div className="resource-link"><Link2 size={16}/><span>{report.topology.service} · <code>{report.topology.resourceId}</code></span></div>
      <div className="resource-cards">
        <article><Server size={20}/><h4>计算</h4><code>{report.compute.id}</code><strong>{report.compute.cpuPercent}% <small>CPU</small></strong><p>{report.compute.vcpus} vCPU · {report.compute.memoryGiB} GiB 内存</p><span>{report.compute.status} · {report.compute.ownerGroup}</span></article>
        <article><HardDrive size={20}/><h4>存储</h4><code>{report.storage.id}</code><strong>{report.storage.usedPercent}% <small>已用空间</small></strong><p>{report.storage.usedGiB} / {report.storage.capacityGiB} GiB</p><span>{report.storage.status} · {report.storage.ownerGroup}</span></article>
        <article><Network size={20}/><h4>网络</h4><code>{report.network.id}</code><strong>{report.network.latencyMs} ms <small>延迟</small></strong><p>丢包 {report.network.packetLossPercent}% · {report.network.cidr}</p><span>{report.network.status} · {report.network.ownerGroup}</span></article>
      </div>
      <div className="findings"><h4>资源诊断证据</h4>{report.findings.length?report.findings.map(f=><p key={f.resourceId}><span className="pill light">{f.domain}</span> <code>{f.resourceId}</code> · {f.evidence}</p>):<p>未发现超过教学阈值的资源指标。</p>}</div>
    </>}
    {incident&&<article className="ticket" aria-label="Incident 结果"><div className="section-title"><h4>Incident · {incident.id}</h4><span className="pill">处理中</span></div><p>{incident.summary}</p><dl><dt>关联资源</dt><dd>{incident.resourceId}</dd><dt>处理组</dt><dd>{incident.assignmentGroup}</dd><dt>优先级</dt><dd>{incident.priority} · 教学固定级别</dd><dt>恢复状态</dt><dd>待验证服务恢复</dd></dl></article>}
    {problem&&<article className="ticket" aria-label="Problem 结果"><div className="section-title"><h4>Problem · {problem.id}</h4><span className="pill">调查中</span></div><dl><dt>关联资源</dt><dd>{problem.resourceId}</dd><dt>关联事件</dt><dd>{problem.incidentIds.join('、')}</dd><dt>根因</dt><dd>待确认；资源异常仅为调查线索</dd></dl></article>}
    {change&&<article className="ticket" aria-label="Change 结果"><div className="section-title"><h4>Change · {change.id}</h4><span className="pill">草案 · 待审批</span></div><dl><dt>关联资源</dt><dd>{change.resourceId}</dd><dt>关联问题</dt><dd>{change.problemId}</dd><dt>实施状态</dt><dd>尚未实施</dd></dl></article>}
    {proposal&&<section className="proposal"><h4><FileText size={16}/> {proposal.title}</h4><h5>建议实施步骤</h5><ol>{proposal.steps.map(s=><li key={s}>{s}</li>)}</ol><h5>回退方案</h5><ul>{proposal.rollback.map(s=><li key={s}>{s}</li>)}</ul><h5>验收要求</h5><ul>{proposal.validation.map(s=><li key={s}>{s}</li>)}</ul><p>实施前需独立评估、审批并安排窗口。</p></section>}
    {!!articles?.length&&<section><h4>知识参考</h4>{articles.map(a=><details key={a.id}><summary>{a.id} · {a.title}</summary><p>{a.scope}</p><ol>{a.steps.map(s=><li key={s}>{s}</li>)}</ol><p>规避建议：{a.workaround}</p></details>)}</section>}
  </div>;
}
