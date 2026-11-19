import {readFile,writeFile,mkdir,rename} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {dirname,resolve} from 'node:path';
import registry from '../skills/registry.json';
import {parseIntent,validatePlan,runWorkflow,clone,type Rule} from '../src/engine';
import {freshOperations,restoreOperations} from '../src/operations';
import {freshDevelopment,restoreDevelopment} from '../src/development';
import type {InvokeRequest,SandboxState,SkillDefinition,SkillInvocation,SkillStep} from '../src/skill-types';
import type {MysqlRuntime} from './temporal/runtime';

export function freshSandbox():SandboxState {return {version:2,revision:0,rules:[],operations:freshOperations(),development:freshDevelopment(),invocations:[]}}
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);

function validateObjects(value:Partial<SandboxState>) {
  if(!Array.isArray(value.rules)||value.rules.some((r:Rule)=>!r||typeof r.id!=='string'||!['lab-db-01','lab-db-02'].includes(r.resourceId)||!['cpu','memory'].includes(r.metric)||!Number.isFinite(r.threshold)||r.threshold<=0||r.threshold>=100||!Number.isInteger(r.minutes)||r.minutes<1||r.minutes>30))throw Error('模拟规则存档无效。');
  if(new Set(value.rules.map(r=>`${r.resourceId}:${r.metric}`)).size!==value.rules.length)throw Error('模拟规则存档重复。');
  if(!value.operations||!equal(restoreOperations(value.operations),value.operations))throw Error('ITSM 存档无效。');
  if(!value.development||!equal(restoreDevelopment(value.development),value.development))throw Error('研发存档无效。');
  if(value.run)validatePlan(value.run.plan);
}

export class SkillService {
  private state?:SandboxState;
  private pending:Promise<unknown>=Promise.resolve();
  readonly definitions:SkillDefinition[]=registry;
  constructor(readonly projectRoot:string,readonly statePath=resolve(projectRoot,'.runtime/skill-state.json'),readonly mysql?:MysqlRuntime){}

  private enqueue<T>(work:()=>Promise<T>):Promise<T>{const next=this.pending.then(work);this.pending=next.catch(()=>{});return next}
  private async load():Promise<SandboxState>{
    if(this.state)return this.state;
    try{
      const state=JSON.parse(await readFile(this.statePath,'utf8')) as SandboxState;
      if(state.version!==2||!Number.isInteger(state.revision)||state.revision<0||!Array.isArray(state.invocations))throw Error('Skill 存档版本或格式无效。');
      validateObjects(state);this.state=state;
    }catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')this.state=freshSandbox();else throw error}
    return this.state;
  }
  private async commit(state:SandboxState){
    await mkdir(dirname(this.statePath),{recursive:true});
    const temp=`${this.statePath}.${randomUUID()}.tmp`;
    await writeFile(temp,JSON.stringify(state,null,2)+'\n','utf8');await rename(temp,this.statePath);this.state=state;
  }
  async snapshot(){await this.pending;void this.mysql?.reconcile();return this.project(await this.load())}
  private project(state:SandboxState){return clone(this.mysql?.project(state)??state)}
  async invocation(id:string){return this.mysql?.lookup(id)??(await this.snapshot()).invocations.find(i=>i.id===id)}
  async definition(id:string){
    const skill=this.definitions.find(s=>s.id===id);if(!skill)throw Error('Skill 未注册。');
    const markdown=await readFile(resolve(this.projectRoot,skill.definition),'utf8');
    if(!markdown.startsWith('---\n')||!markdown.includes(`\nname: ${skill.id}\n`))throw Error('SKILL.md 身份与注册表不一致。');
    return {skill,markdown,sha256:createHash('sha256').update(markdown).digest('hex')};
  }
  reset(){return this.enqueue(async()=>{if(this.mysql?.store.all().length)throw Error('已有持久化 MySQL 申请，不能用重置演示删除审批与恢复依据。新演示请使用独立 DEMO_STATE_FILE 和 DEMO_TASK_QUEUE。');const old=await this.load(),next=freshSandbox();next.revision=old.revision+1;await this.commit(next);return this.project(next)})}
  importBrowser(value:Partial<SandboxState>){return this.enqueue(async()=>{
    const old=await this.load();if(old.revision!==0)throw Error('共享状态已有记录，不能覆盖导入。');
    const next={...freshSandbox(),rules:value.rules,operations:value.operations??freshOperations(),development:value.development??freshDevelopment(),run:value.run,intent:value.intent,revision:1} as SandboxState;
    validateObjects(next);await this.commit(next);return clone(next);
  })}
  invoke(request:InvokeRequest){return this.enqueue(async()=>{
    if(!request||typeof request.intent!=='string'||request.intent.length>500||typeof(request.skillId??'auto')!=='string'||!['cli','workbench'].includes(request.source??'cli'))throw Error('Skill 调用参数无效。');
    if(request.requestId!==undefined&&(typeof request.requestId!=='string'||!/^[a-zA-Z0-9-]{1,100}$/.test(request.requestId)))throw Error('调用 ID 无效。');
    const state=clone(await this.load());
    const invocationId=request.requestId??`skill-${randomUUID()}`;
    const prior=this.mysql?.lookup(invocationId)??state.invocations.find(i=>i.id===invocationId);
    if(prior){if(prior.intent!==request.intent||prior.requestedSkill!==(request.skillId??'auto')||prior.fault!==(request.fault??'none')||prior.source!==(request.source??'cli'))throw Error('同一调用 ID 的请求内容不一致。');void this.mysql?.reconcile();return {invocation:clone(prior),state:this.project(state)}}
    const invocation:SkillInvocation={id:invocationId,createdAt:new Date().toISOString(),source:request.source??'cli',intent:request.intent,requestedSkill:request.skillId??'auto',fault:request.fault??'none',status:'rejected',steps:[]};
    let stage:SkillStep['stage']='request';
    const record=(detail:string)=>invocation.steps.push({stage,status:'succeeded',detail});
    try{
      record(`收到 ${invocation.source==='cli'?'Skill 脚本':'工作台'} 请求`);
      stage='match';const plan=parseIntent(request.intent);
      const matches=this.definitions.filter(s=>s.workflows.includes(plan.spec.goal)&&(invocation.requestedSkill==='auto'||s.id===invocation.requestedSkill));
      if(matches.length!==1)throw Error('指定 Skill 未注册或不支持该 Workflow；未执行业务动作。');
      const skill=matches[0];invocation.skill=clone(skill);record(`${invocation.requestedSkill==='auto'?'离线规则匹配':'显式指定'} ${skill.id}，任务 ${plan.spec.goal}`);
      stage='load';const loaded=await this.definition(skill.id);invocation.definitionSha256=loaded.sha256;record(`读取 ${skill.definition}，版本 ${skill.version}，记录内容指纹`);
      if(skill.entrypoint!=='run-workflow-v1')throw Error('Skill 执行入口未注册。');
      stage='plan';invocation.plan=clone(plan);record(plan.spec.goal==='request-mysql'&&this.mysql?'Skill 绑定 Temporal mysqlRequestV1：校验 → 审批 → 幂等交付 → 验收':`Skill 绑定 Workflow ${plan.spec.goal}，${plan.nodes.length} 个 Subflow`);
      stage='validate';validatePlan(plan);record('参数、Workflow 授权范围与子流程顺序校验通过');
      if(plan.spec.goal==='request-mysql'&&this.mysql){
        stage='execute';const accepted=this.mysql.accept(invocation,state.development);
        return {invocation:accepted,state:this.project(state)};
      }
      stage='execute';const run=runWorkflow(plan,state.rules,request.fault??'none',undefined,state.operations,state.development);
      invocation.run=run;invocation.status=run.status==='succeeded'?'succeeded':'blocked';
      invocation.steps.push({stage,status:run.status==='succeeded'?'succeeded':'blocked',detail:`${run.outcome}；${run.events.length} 条 Action 记录，${run.writes} 次写入`});
      if(run.gap)invocation.error=run.gap;
      state.run=run;
    }catch(error){invocation.error=error instanceof Error?error.message:'Skill 调用失败';invocation.steps.push({stage,status:'blocked',detail:invocation.error});state.run=undefined}
    state.intent=request.intent;state.invocations=[...state.invocations,invocation].slice(-50);state.revision++;
    await this.commit(state);return {invocation:clone(invocation),state:this.project(state)};
  })}
}
