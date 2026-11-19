import {DatabaseSync} from 'node:sqlite';
import {mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {createHash} from 'node:crypto';
import type {SkillInvocation} from '../../src/skill-types';
import type {DevelopmentState, MysqlRequestSpec, MysqlInstance} from '../../src/development';
import type {ApprovalDecision,MysqlExecution,MysqlPhase,MysqlFault} from '../../src/mysql-types';
import {MYSQL_TERMINAL} from '../../src/mysql-types';

type StoredRequest={invocation:SkillInvocation;view:MysqlExecution;fault:MysqlFault;baseline:DevelopmentState;evidenceAvailable:boolean};
export interface Job {id:string;appName:string;readyAt:number;database:MysqlInstance;ready:boolean}
const digest=(s:string)=>createHash('sha256').update(s).digest('hex').slice(0,20);
export const fingerprint=(i:SkillInvocation)=>JSON.stringify([i.intent,i.requestedSkill,i.fault,i.source]);
export class MysqlStore {
  readonly db:DatabaseSync;
  constructor(readonly path:string){
    mkdirSync(dirname(path),{recursive:true});this.db=new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS meta(id INTEGER PRIMARY KEY CHECK(id=1),revision INTEGER NOT NULL);
      INSERT OR IGNORE INTO meta VALUES(1,0);
      CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, app_name TEXT NOT NULL UNIQUE, data TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS approvals(id TEXT PRIMARY KEY, data TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0);`);
  }
  close(){this.db.close()}
  revision(){return (this.db.prepare('SELECT revision FROM meta WHERE id=1').get() as {revision:number}).revision}
  transaction<T>(fn:()=>T):T {this.db.exec('BEGIN IMMEDIATE');try{const result=fn();this.db.exec('COMMIT');return result}catch(e){this.db.exec('ROLLBACK');throw e}}
  read(id:string):StoredRequest {const row=this.db.prepare('SELECT data FROM requests WHERE id=?').get(id) as {data:string}|undefined;if(!row)throw Error('未找到 Temporal MySQL 申请。');return JSON.parse(row.data)}
  find(id:string){try{return this.read(id)}catch(error){if(error instanceof Error&&error.message==='未找到 Temporal MySQL 申请。')return undefined;throw error}}
  all():StoredRequest[]{return (this.db.prepare('SELECT data FROM requests ORDER BY rowid').all() as {data:string}[]).map(r=>JSON.parse(r.data))}
  private write(id:string,r:StoredRequest){r.view.updatedAt=new Date().toISOString();this.db.prepare('UPDATE requests SET data=? WHERE id=?').run(JSON.stringify(r),id);this.db.exec('UPDATE meta SET revision=revision+1 WHERE id=1')}
  mutate<T>(id:string,fn:(request:StoredRequest)=>T){return this.transaction(()=>{const r=this.read(id);const before=JSON.stringify(r);const result=fn(r);if(before!==JSON.stringify(r))this.write(id,r);return result})}
  event(r:StoredRequest,key:string,detail:string){if(!r.view.events.some(e=>e.key===key))r.view.events.push({key,detail,at:new Date().toISOString()})}
  create(invocation:SkillInvocation,baseline:DevelopmentState){
    return this.transaction(()=>{
      const prior=this.find(invocation.id);if(prior){if(fingerprint(prior.invocation)!==fingerprint(invocation))throw Error('同一调用 ID 的请求内容不一致。');return prior}
      const spec=invocation.plan?.spec;if(spec?.goal!=='request-mysql')throw Error('仅支持 MySQL 申请。');
      const view:MysqlExecution={engine:'temporal',workflowId:'mysql-'+invocation.id,requestId:'REQ-T-'+digest(invocation.id),spec,phase:'queued',events:[],updatedAt:new Date().toISOString()};
      const record:StoredRequest={invocation,view,baseline,fault:invocation.fault as MysqlFault,evidenceAvailable:invocation.fault!=='no-data'};
      this.event(record,'accepted','Skill 已读取定义并校验参数；持久保存启动请求，尚未完成交付。');
      this.db.prepare('INSERT INTO requests(id,fingerprint,data) VALUES(?,?,?)').run(invocation.id,fingerprint(invocation),JSON.stringify(record));this.db.exec('UPDATE meta SET revision=revision+1 WHERE id=1');return record;
    });
  }
  phase(id:string,phase:MysqlPhase,detail:string){return this.mutate(id,r=>{if(MYSQL_TERMINAL.includes(r.view.phase))return;r.view.phase=phase;this.event(r,phase,detail)})}
  started(id:string,runId:string){this.mutate(id,r=>{r.view.runId=runId;delete r.view.transportError;this.event(r,'started','Temporal 已接受工作流，运行历史由 Temporal 持久保存。')})}
  transportError(id:string,error:string){this.mutate(id,r=>{r.view.transportError=error})}
  decide(id:string,decision:ApprovalDecision){return this.transaction(()=>{
    const r=this.read(id);const prior=this.decision(id);
    if(prior){if(prior.decision!==decision.decision||prior.comment!==decision.comment)throw Error('已有不同审批决定，不能覆盖。');return prior}
    if(r.view.phase!=='waiting_approval')throw Error('当前申请不处于等待审批状态。');
    this.db.prepare('INSERT INTO approvals(id,data) VALUES(?,?)').run(id,JSON.stringify(decision));r.view.approval=decision;this.event(r,'approval',decision.decision==='approve'?'演示审批人批准申请。':'演示审批人拒绝申请。');this.write(id,r);return decision;
  })}
  decision(id:string):ApprovalDecision|undefined {const row=this.db.prepare('SELECT data FROM approvals WHERE id=?').get(id) as {data:string}|undefined;return row?JSON.parse(row.data):undefined}
  unsent(){return (this.db.prepare('SELECT id FROM approvals WHERE sent=0').all() as {id:string}[]).map(r=>r.id)}
  markSent(id:string){this.db.prepare('UPDATE approvals SET sent=1 WHERE id=?').run(id)}
  allowEvidence(id:string){this.mutate(id,r=>{if(r.view.phase!=='waiting_verification')throw Error('仅能为等待验收证据的申请补充模拟数据。');r.evidenceAvailable=true;this.event(r,'evidence-arrived','演示观测适配器现在可返回合成证据。')})}
  jobs():Job[]{return (this.db.prepare('SELECT data FROM jobs').all() as {data:string}[]).map(r=>JSON.parse(r.data))}
  private checkCapacity(r:StoredRequest,spec:MysqlRequestSpec){
    const jobs=this.jobs();const existing=jobs.find(j=>j.appName===spec.appName);const legacy=r.baseline.databases;
    const old=legacy.find(d=>d.appId===r.view.application?.id);
    if(existing&&existing.database.storageGiB!==spec.storageGiB||old&&old.storageGiB!==spec.storageGiB)throw Error('MySQL 规格冲突，保留原实例。');
    const names=new Set(jobs.map(j=>j.appName));const unrepresented=legacy.filter(d=>!names.has(r.baseline.applications.find(a=>a.id===d.appId)?.name??''));
    const used=jobs.reduce((n,j)=>n+j.database.storageGiB,0)+unrepresented.reduce((n,d)=>n+d.storageGiB,0);
    if(r.fault==='quota-exceeded'||!existing&&!old&&(jobs.length+unrepresented.length>=2||used+spec.storageGiB>100))throw Error('MySQL 配额不足，未提交交付任务。');
    return {existing,old};
  }
  validate(id:string){return this.mutate(id,r=>{
    const application=r.baseline.applications.find(a=>a.name===r.view.spec.appName);if(!application)throw Error('请先运行“申请应用”，登记目标应用。');
    r.view.application=application;this.checkCapacity(r,r.view.spec);this.event(r,'preflight','应用、sandbox 规格和团队配额校验通过。');return application;
  })}
  submit(id:string,delayMs:number){return this.transaction(()=>{
    const r=this.read(id);if(this.decision(id)?.decision!=='approve')throw Error('缺少明确批准记录，禁止交付。');
    const app=r.view.application;if(!app)throw Error('缺少已校验应用。');
    const {existing,old}=this.checkCapacity(r,r.view.spec);
    const job:Job=existing??{id:'JOB-T-'+digest(id),appName:r.view.spec.appName,readyAt:Date.now()+delayMs,ready:!!old,database:old??{id:'MYSQL-T-'+digest(id),appId:app.id,requestId:r.view.requestId,environment:'sandbox',status:'ready',engine:'MySQL',version:'8.0',vcpus:2,memoryGiB:4,storageGiB:r.view.spec.storageGiB,endpoint:'mysql-'+app.name+'.example'}};
    if(!existing)this.db.prepare('INSERT INTO jobs(id,app_name,data) VALUES(?,?,?)').run(job.id,job.appName,JSON.stringify(job));
    r.view.jobId=job.id;this.event(r,'job-submitted',existing?'按应用与规格复用同一交付任务：'+job.id:'幂等提交模拟交付任务：'+job.id);this.write(id,r);return job.id;
  })}
  readDelivery(id:string){return this.transaction(()=>{
    const r=this.read(id);const job=this.jobs().find(j=>j.id===r.view.jobId);if(!job)throw Error('外部交付任务不存在。');
    if(!job.ready&&Date.now()>=job.readyAt){job.ready=true;this.db.prepare('UPDATE jobs SET data=? WHERE id=?').run(JSON.stringify(job),job.id)}
    if(!job.ready)return false;
    const db=job.database;if(db.appId!==r.view.application?.id||db.storageGiB!==r.view.spec.storageGiB||db.environment!==r.view.spec.environment||db.status!=='ready')throw Error('平台回读与批准规格不一致。');
    if(!r.view.database){r.view.database=db;this.event(r,'resource-readback','平台回读实例就绪且规格匹配：'+db.id);this.write(id,r)}return true;
  })}
  verify(id:string){return this.mutate(id,r=>{
    const db=r.view.database;if(!db)throw Error('未完成平台回读，不能执行验收。');
    const now=new Date().toISOString();r.view.evidence={source:'demo-observability',synthetic:true,entityId:db.id,observedAt:now,window:{from:new Date(Date.now()-60_000).toISOString(),to:now},complete:r.evidenceAvailable,checks:r.evidenceAvailable?[{name:'实例就绪且规格匹配',passed:true},{name:'合成指标样本完整',passed:true}]:[],...(!r.evidenceAvailable?{reason:'no_data：演示观测适配器尚无样本，不能判定健康。'}:{})};
    this.event(r,r.evidenceAvailable?'verified':'no-data',r.evidenceAvailable?'平台回读与合成观测验收通过。':'观测证据缺失，保留已交付实例并等待补验。');return r.evidenceAvailable;
  })}
  finish(id:string,phase:'fulfilled'|'denied'|'failed',error?:string){this.mutate(id,r=>{
    if(MYSQL_TERMINAL.includes(r.view.phase))return;
    if(phase==='fulfilled'&&(!r.view.database||!r.view.evidence?.complete||r.view.approval?.decision!=='approve'))throw Error('缺少批准、资源回读或完整证据，不能履约。');
    r.view.phase=phase;r.view.error=error;this.event(r,phase,error??'申请已履约；交付与证据引用已持久化。');
  })}
}
