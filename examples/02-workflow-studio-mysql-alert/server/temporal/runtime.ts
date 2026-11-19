import {Client,Connection,WorkflowExecutionAlreadyStartedError,WorkflowIdReusePolicy} from '@temporalio/client';
import type {SkillInvocation,SandboxState} from '../../src/skill-types';
import type {DevelopmentState} from '../../src/development';
import type {MysqlWorkflowInput} from '../../src/mysql-types';
import {MYSQL_TERMINAL,MYSQL_PHASE_LABELS} from '../../src/mysql-types';
import {MysqlStore} from './store';
import {temporalConfig} from './config';

export class MysqlRuntime {
  readonly store:MysqlStore;
  private client?:Client;
  private connecting?:Promise<Client>;
  private reconciling?:Promise<void>;
  constructor(readonly config=temporalConfig()){this.store=new MysqlStore(config.dbPath)}
  private async connect(){
    if(this.client)return this.client;
    if(!this.connecting)this.connecting=(async()=>{const connection=await Connection.connect({address:this.config.address,connectTimeout:2_000});return this.client=new Client({connection,namespace:this.config.namespace})})().finally(()=>{this.connecting=undefined});
    return this.connecting;
  }
  async close(){await this.reconciling;await this.client?.connection.close();this.store.close()}
  lookup(id:string){const record=this.store.find(id);return record?this.invocation(record.invocation.id):undefined}
  accept(invocation:SkillInvocation,baseline:DevelopmentState){
    if(!['none','quota-exceeded','timeout','no-data'].includes(invocation.fault))throw Error('该演示条件不适用于 Temporal MySQL 流程。');
    this.store.create(invocation,baseline);void this.reconcile();return this.invocation(invocation.id);
  }
  invocation(id:string):SkillInvocation {
    const {invocation,view}=this.store.read(id);
    const status:SkillInvocation['status']=view.phase==='queued'?'accepted':view.phase==='fulfilled'?'succeeded':['denied','failed','waiting_approval','waiting_delivery','waiting_verification'].includes(view.phase)?view.phase as SkillInvocation['status']:'running';
    return {...invocation,status,error:view.error,mysql:view,steps:[...invocation.steps,{stage:'execute',status:view.phase==='failed'||view.phase==='denied'?'blocked':view.phase==='fulfilled'?'succeeded':'running',detail:'Temporal · '+MYSQL_PHASE_LABELS[view.phase]+' · '+view.workflowId}]};
  }
  project(state:SandboxState):SandboxState {
    const calls=this.store.all().map(r=>this.invocation(r.invocation.id));
    const invocations=[...state.invocations,...calls].sort((a,b)=>a.createdAt.localeCompare(b.createdAt));
    const latest=invocations.at(-1);
    return {...state,revision:state.revision+this.store.revision(),invocations,temporalEnabled:true,...(latest?.mysql?{intent:latest.intent,run:undefined}:{})};
  }
  async decide(id:string,decision:unknown,comment:unknown){
    if(!['approve','deny'].includes(String(decision))||typeof comment!=='string'||comment.length>500||!comment.trim())throw Error('审批必须提供 approve / deny 和 1—500 字说明。');
    this.store.decide(id,{decision:decision as 'approve'|'deny',actor:'demo-approver',comment:comment.trim(),at:new Date().toISOString()});void this.reconcile();return this.invocation(id);
  }
  evidence(id:string){this.store.allowEvidence(id);return this.invocation(id)}
  reconcile():Promise<void>{
    if(this.reconciling)return this.reconciling;
    this.reconciling=this.flush().catch(error=>console.error('Temporal reconciliation:',error instanceof Error?error.message:String(error))).finally(()=>{this.reconciling=undefined});return this.reconciling;
  }
  private async flush(){
    const pending=this.store.all().filter(r=>!r.view.runId&&!MYSQL_TERMINAL.includes(r.view.phase));
    const approvals=this.store.unsent();if(!pending.length&&!approvals.length)return;
    let client:Client;
    try{client=await this.connect()}catch(error){for(const r of pending)this.store.transportError(r.invocation.id,'Temporal 暂不可达；已持久受理，将重试启动同一运行。'+String(error));return}
    for(const r of pending){
      const id=r.invocation.id;
      try{
        const input:MysqlWorkflowInput={invocationId:id,approvalTimeoutMs:this.config.approvalTimeoutMs,deliveryTimeoutMs:this.config.deliveryTimeoutMs,verificationTimeoutMs:this.config.verificationTimeoutMs,pollMs:this.config.pollMs};
        try{const handle=await client.connection.withDeadline(Date.now()+5000,()=>client.workflow.start('mysqlRequestV1',{taskQueue:this.config.taskQueue,workflowId:r.view.workflowId,workflowIdReusePolicy:WorkflowIdReusePolicy.REJECT_DUPLICATE,args:[input]}));this.store.started(id,handle.firstExecutionRunId)}
        catch(error){if(!(error instanceof WorkflowExecutionAlreadyStartedError))throw error;const actual=await client.connection.withDeadline(Date.now()+5000,()=>client.workflow.getHandle(r.view.workflowId).describe());this.store.started(id,actual.runId)}
      }catch(error){this.store.transportError(id,'启动结果待确认，重试时复用 Workflow ID。'+String(error))}
    }
    for(const id of approvals){try{await client.connection.withDeadline(Date.now()+5000,()=>client.workflow.getHandle(this.store.read(id).view.workflowId).signal('approvalChanged'));this.store.markSent(id)}catch(error){if(MYSQL_TERMINAL.includes(this.store.read(id).view.phase))this.store.markSent(id);else console.error('Approval notification pending:',String(error))}}
  }
}
