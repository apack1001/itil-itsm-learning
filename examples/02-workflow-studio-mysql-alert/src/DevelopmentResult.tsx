import {CheckCircle,AlertCircle,GitBranch,Package,Database,Code2} from 'lucide-react';
import type {DevelopmentOutput,DevelopmentState} from './development';

export function DevelopmentLedger({state}:{state:DevelopmentState}) {
  if(!state.applications.length&&!state.requests.length)return null;
  return <details className="development-ledger"><summary>研发交付台账 · {state.applications.length} 个应用 · {state.builds.length} 次构建 · {state.deployments.length} 次发布／回滚</summary>
    <div className="ledger-scroll"><table><thead><tr><th>应用</th><th>MySQL</th><th>最近构建</th><th>测试环境版本</th></tr></thead><tbody>{state.applications.map(app=>{
      const database=state.databases.find(d=>d.appId===app.id),build=state.builds.filter(b=>b.appId===app.id).at(-1),env=state.environments.find(e=>e.appId===app.id),deployment=state.deployments.find(d=>d.id===env?.activeDeploymentId);
      return <tr key={app.id}><td>{app.name}<small>{app.id}</small></td><td>{database?`${database.storageGiB} GiB · ready`:'未申请'}</td><td>{build?`${build.source.revision} · ${build.status==='succeeded'?'通过':'失败'}`:'未构建'}</td><td>{deployment?`${deployment.revision} · ${deployment.kind==='rollback'?'已回滚':'运行中'}`:'未发布'}</td></tr>;
    })}</tbody></table></div>
    {!!state.requests.length&&<p>申请单：{state.requests.map(r=>`${r.id} ${r.spec.goal==='request-app'?'应用':'MySQL'} / ${r.status==='fulfilled'?'已履约':'已受理'}`).join('；')}</p>}
  </details>;
}

export default function DevelopmentResult({value}:{value:DevelopmentOutput}) {
  const {request,application,repository,environment,pipeline,database,build,artifact,deployment,quota}=value;
  return <div className="development-result">
    {request&&<article className="ticket" aria-label="申请单结果"><div className="section-title"><h4>Request · {request.id}</h4><span className="pill">{request.status==='fulfilled'?'已履约':'已受理'}</span></div><dl><dt>申请内容</dt><dd>{request.spec.goal==='request-app'?'申请应用':'申请 MySQL'} · {request.spec.appName}</dd><dt>准入策略</dt><dd>测试环境标准目录 · 教学自动准入</dd><dt>交付对象</dt><dd>{request.delivery?.id??'等待交付与回读'}</dd></dl></article>}
    {application&&<article className="ticket" aria-label="应用交付结果"><div className="section-title"><h4><Code2 size={16}/> {application.name}</h4><span className="pill light">{application.runtime}</span></div><dl><dt>应用</dt><dd>{application.id} · {application.team}</dd><dt>负责人</dt><dd>{application.owner}</dd>{repository&&<><dt>代码仓库</dt><dd><code>{repository.url}</code><small className="field-note">{repository.branch} 分支 · 合成仓库</small></dd></>}{environment&&<><dt>测试环境</dt><dd>{environment.id} · sandbox</dd></>}{pipeline&&<><dt>流水线</dt><dd>{pipeline.id}<small className="field-note">{pipeline.stages.join(' → ')} → 制品 → 发布验收</small></dd></>}</dl></article>}
    {quota&&<div className="quota-bar"><Database size={16}/><span>申请前配额：{quota.usedInstances} / {quota.maxInstances} 个实例 · {quota.usedStorageGiB} / {quota.totalStorageGiB} GiB · 本次新增 {quota.additionalStorageGiB} GiB</span></div>}
    {database&&<article className="ticket" aria-label="MySQL 交付结果"><div className="section-title"><h4>MySQL · {database.id}</h4><span className="pill">已就绪 · 合成实例</span></div><dl><dt>规格</dt><dd>{database.vcpus} 核 / {database.memoryGiB} GiB 内存 / {database.storageGiB} GiB 存储</dd><dt>关联应用</dt><dd>{database.appId}</dd><dt>申请单</dt><dd>{database.requestId}</dd><dt>端点</dt><dd><code>{database.endpoint}</code><small className="field-note">仅元数据演示，无真实实例或数据库凭据</small></dd></dl></article>}
    {build&&<article className="build-card" aria-label="CI 构建结果"><div className="section-title"><h4><GitBranch size={16}/> {build.id} · {build.source.revision}</h4><span className={`pill ${build.status==='failed'?'failed':''}`}>{build.status==='succeeded'?'构建通过':'构建失败'}</span></div><p>合成 commit <code>{build.source.commit.slice(0,12)}</code> · {build.source.testCount} 项模拟测试</p><div className="build-stages">{build.stages.map(s=><div key={s.name} className={s.status}>{s.status==='failed'?<AlertCircle size={16}/>:<CheckCircle size={16}/>}<span>{s.name}<small>{s.status==='passed'?'通过':s.status==='failed'?'失败':'未执行'}</small></span></div>)}</div></article>}
    {artifact&&<article className="ticket" aria-label="构建制品结果"><div className="section-title"><h4><Package size={16}/> {artifact.id}</h4><span className="pill light">{artifact.revision}</span></div><dl><dt>来源构建</dt><dd>{artifact.buildId}</dd><dt>制品引用</dt><dd><code>{artifact.image}</code></dd><dt>追溯关系</dt><dd>版本 → commit → 成功构建 → 制品指纹（合成）</dd></dl></article>}
    {deployment&&<article className="ticket" aria-label="CD 发布结果"><div className="section-title"><h4>{deployment.kind==='rollback'?'Rollback':'Deployment'} · {deployment.id}</h4><span className={`pill ${deployment.status==='failed'?'failed':''}`}>{deployment.status==='failed'?'健康检查失败':deployment.kind==='rollback'?'回滚成功':'发布成功'}</span></div><dl><dt>目标版本</dt><dd>{deployment.revision} · {deployment.artifactId}</dd><dt>当前发布</dt><dd>{environment?.activeDeploymentId??'尚无运行版本'}</dd><dt>上一发布</dt><dd>{deployment.previousDeploymentId??'首次发布'}</dd><dt>验收结果</dt><dd>{deployment.status==='succeeded'?'合成健康检查通过，运行制品回读一致':'原运行版本保持不变；本次尝试未成为运行版本'}</dd></dl></article>}
  </div>;
}
