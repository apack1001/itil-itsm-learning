import fixtures from '../materials/fixtures.json';
import { byAction, bySubflow, workflows } from './catalog';
import {freshOperations,runOperations,type OperationsSpec,type OperationsState,type OperationsOutput} from './operations';
import {freshDevelopment,parseDevelopmentIntent,validateDevelopmentSpec,runDevelopment,type DevelopmentSpec,type DevelopmentState,type DevelopmentOutput} from './development';
export type Metric='cpu'|'memory';
export type AlertGoal='ensure'|'inspect'|'observe';
export type Goal=AlertGoal|OperationsSpec['goal']|DevelopmentSpec['goal'];
export type Fault='none'|'no-data'|'timeout'|'conflict'|'quota-exceeded'|'build-failed'|'deploy-failed';
export interface AlertSpec {resourceId:string;metric:Metric;threshold:number;minutes:number;goal:AlertGoal;dashboard:boolean}
export type Spec=AlertSpec|OperationsSpec|DevelopmentSpec;
export interface Plan {version:1;planner:'offline';strategy:'reuse'|'compose';spec:Spec;nodes:string[]}
export interface Rule {id:string;resourceId:string;metric:Metric;threshold:number;minutes:number}
export interface Trace {subflow:string;action:string;status:'succeeded'|'blocked'|'recovered';input:unknown;output:unknown}
export interface Run {id:string;plan:Plan;status:'running'|'succeeded'|'blocked';events:Trace[];nodeStates:Record<string,string>;outcome:string;gap?:string;rule?:Rule;dashboard?:{title:string;unit:string;samples:number[]};writes:number;limits:string[];operations?:OperationsOutput;development?:DevelopmentOutput}
export const examples:{name:string;intent:string;goal:Goal}[] = [
  {name:'CPU 告警',intent:'为 lab-db-01 配置 CPU 超过 80% 持续 5 分钟的告警。',goal:'ensure'},
  {name:'内存＋面板',intent:'为 lab-db-01 配置内存超过 85% 持续 5 分钟的告警，并返回面板。',goal:'ensure'},
  {name:'只检查',intent:'只检查 lab-db-01 的 CPU 告警。',goal:'inspect'},
  {name:'指标查询',intent:'查看 lab-db-01 的 CPU 指标和面板。',goal:'observe'},
  {name:'资源联合诊断',intent:'查看 lab-db-01 的计算、存储和网络资源。',goal:'resources'},
  {name:'Incident 分派',intent:'登记 lab-db-01 的 Incident 并分派。',goal:'incident'},
  {name:'Problem 关联',intent:'关联 lab-db-01 的 Problem。',goal:'problem'},
  {name:'Change 草案',intent:'规划 lab-db-01 的 Change 草案。',goal:'change'},
  {name:'申请应用',intent:'申请应用 lab-order-api，使用 Node.js 模板。',goal:'request-app'},
  {name:'申请 MySQL',intent:'为 lab-order-api 申请 MySQL，存储 20 GiB。',goal:'request-mysql'},
  {name:'构建应用',intent:'构建应用 lab-order-api 的 v1。',goal:'build'},
  {name:'发布应用',intent:'发布应用 lab-order-api 的 v1 到测试环境。',goal:'release'},
  {name:'构建 v2',intent:'构建应用 lab-order-api 的 v2。',goal:'build'},
  {name:'发布 v2',intent:'发布应用 lab-order-api 的 v2 到测试环境。',goal:'release'},
  {name:'回滚应用',intent:'回滚应用 lab-order-api 到上一版本。',goal:'rollback'},
];
export const clone=<T>(x:T):T=>structuredClone(x);
export const key=(s:Pick<AlertSpec,'resourceId'|'metric'>)=>`${s.resourceId}:${s.metric}`;
export const equal=(a:Rule,b:AlertSpec)=>a.resourceId===b.resourceId&&a.metric===b.metric&&a.threshold===b.threshold&&a.minutes===b.minutes;
export function makePlan(spec:Spec):Plan {
  const nodes=[...workflows.find(w=>w.id===spec.goal)!.nodes];
  if('metric' in spec&&spec.dashboard&&!nodes.includes('dashboard'))nodes.push('dashboard');
  const composed='metric' in spec?spec.dashboard&&spec.goal!=='observe':spec.goal!=='resources';
  return {version:1,planner:'offline',strategy:composed?'compose':'reuse',spec:clone(spec),nodes};
}
export function parseIntent(text:string):Plan {
  const s=text.trim();
  if(!s||s.length>500)throw Error('请输入一条不超过 500 字的演示意图。');
  if(/删除|修改|覆盖|批量|所有|通知|送达|生产|http|https|密钥|口令|password|token|delete|update|overwrite|notify/i.test(s))throw Error('该意图超出本地教学范围，请使用示例语句。');
  const developmentSpec=parseDevelopmentIntent(s);
  if(developmentSpec){validateDevelopmentSpec(developmentSpec);const plan=makePlan(developmentSpec);validatePlan(plan);return plan}
  if(/申请|构建|发布|回滚/.test(s))throw Error('未支持的研发要求，请使用“申请应用”“申请 MySQL”“构建应用”“发布应用”或“回滚应用”的示例语句。');
  const matches=s.match(/lab-db-\d+|db-\d+\.example/gi)??[];
  if(matches.length!==1)throw Error('请明确一个虚构资源 lab-db-01 或 lab-db-02。');
  const resource=fixtures.resources.find(r=>r.id===matches[0].toLowerCase()||r.hostname===matches[0].toLowerCase());
  if(!resource)throw Error('未找到虚构资源，未执行任何动作。');
  const operationsText=s.replace(matches[0],'RESOURCE').replace(/\s/g,'').replace(/[。.!！]$/,'').toLowerCase();
  const operationsGoals:Record<string,OperationsSpec['goal']>={
    '查看resource的计算、存储和网络资源':'resources',
    '登记resource的incident并分派':'incident',
    '关联resource的problem':'problem',
    '规划resource的change草案':'change',
  };
  const operationsGoal=operationsGoals[operationsText];
  if(operationsGoal){const plan=makePlan({resourceId:resource.id,goal:operationsGoal});validatePlan(plan);return plan}
  const cpu=/cpu/i.test(s),memory=/内存|memory/i.test(s);
  if(cpu===memory)throw Error('一次仅支持 CPU 或内存中的一个指标。');
  const goal:AlertGoal=/只检查/.test(s)?'inspect':/查看/.test(s)?'observe':'ensure';
  if(goal==='ensure'&&!/配置/.test(s))throw Error('请使用“配置”“只检查”或“查看”说明目标。');
  if(goal!=='ensure'&&/配置|创建|超过|持续/.test(s))throw Error('只读意图不能混入配置要求。');
  const thresholdMatch=s.match(/超过\s*(\d+(?:\.\d+)?)\s*%/),minutesMatch=s.match(/持续\s*(\d+(?:\.\d+)?)\s*分钟/);
  if(goal==='ensure'&&(!thresholdMatch||!minutesMatch))throw Error('配置意图必须明确百分比阈值与持续分钟数。');
  // Remove every supported phrase. Anything left is an unsupported requirement, not optional context.
  let rest=s.replace(matches[0],'').replace(/超过\s*\d+(?:\.\d+)?\s*%/,'').replace(/持续\s*\d+(?:\.\d+)?\s*分钟/,'');
  rest=rest.replace(/只检查|查看|配置|CPU|cpu|内存|memory|告警|指标|面板|返回|并|和|为|的|\s|[，。,.!！]/g,'');
  if(rest)throw Error('包含未支持的要求，请使用示例语句；本次没有执行。');
  const spec:AlertSpec={resourceId:resource.id,metric:cpu?'cpu':'memory',threshold:Number(thresholdMatch?.[1]??80),minutes:Number(minutesMatch?.[1]??5),goal,dashboard:/面板/.test(s)||goal==='observe'};
  const plan=makePlan(spec);validatePlan(plan);return plan;
}
export function validatePlan(plan:Plan) {
  const s=plan.spec;
  if(plan.version!==1||plan.planner!=='offline'||!s||!workflows.some(w=>w.id===s.goal))throw Error('计划包含未支持的对象或类型。');
  if('appName' in s)validateDevelopmentSpec(s);
  else if(!fixtures.resources.some(r=>r.id===s.resourceId))throw Error('计划包含未支持的资源。');
  else if('metric' in s){
    if(!['cpu','memory'].includes(s.metric)||!['ensure','inspect','observe'].includes(s.goal)||typeof s.dashboard!=='boolean')throw Error('计划包含未支持的对象或类型。');
    if(!Number.isFinite(s.threshold)||s.threshold<=0||s.threshold>=100||!Number.isInteger(s.minutes)||s.minutes<1||s.minutes>30)throw Error('阈值须在 0 到 100 之间，持续时间须为 1 到 30 的整数。');
  }else if(!['resources','incident','problem','change'].includes(s.goal)||Object.keys(s).some(k=>!['resourceId','goal'].includes(k)))throw Error('资源与 ITSM 计划包含未支持的类型或参数。');
  const expected=makePlan(s);
  if(JSON.stringify(plan.nodes)!==JSON.stringify(expected.nodes)||plan.strategy!==expected.strategy)throw Error('子流程顺序或图结构不符合契约。');
  for(const id of plan.nodes){
    const f=bySubflow[id];if(!f||f.actions.some(a=>!byAction[a]))throw Error('计划包含未注册动作。');
    if(['inspect','observe','resources'].includes(s.goal)&&f.actions.some(a=>byAction[a].write))throw Error('只读任务包含写入动作。');
  }
}
export function freshRules():Rule[]{return []}
export const LIMITS=['仅验证合成规则配置与本地流程。','未验证持续求值与通知送达。','规划采用离线解析，未调用模型。'];
export function runWorkflow(plan:Plan,rules:Rule[],fault:Fault='none',onEvent?:(run:Run)=>void,operations:OperationsState=freshOperations(),development:DevelopmentState=freshDevelopment()):Run {
  validatePlan(plan);
  if(!['none','no-data','timeout','conflict','quota-exceeded','build-failed','deploy-failed'].includes(fault))throw Error('未知演示条件。');
  const s=plan.spec;
  if('appName' in s)return runDevelopment(plan,development,fault,onEvent);
  if(['quota-exceeded','build-failed','deploy-failed'].includes(fault))throw Error('该演示条件仅用于对应的研发流程。');
  if(fault!=='none'&&s.goal!=='ensure')throw Error('异常注入仅用于配置任务。');
  if(!('metric' in s))return runOperations(plan,operations,onEvent);
  const run:Run={id:`run-${crypto.randomUUID()}`,plan:clone(plan),status:'running',events:[],nodeStates:{},outcome:'',writes:0,limits:[...LIMITS]};
  let samples:number[]=[],match='missing';
  const resource=fixtures.resources.find(r=>r.id===s.resourceId)!;
  const existing=()=>rules.find(r=>key(r)===key(s));
  const evidence=(subflow:string,action:string,input:unknown,output:unknown,status:Trace['status']='succeeded')=>{
    run.events.push({subflow,action,input:clone(input),output:clone(output),status});onEvent?.(clone(run));
  };
  let current='',currentAction='';
  try {
    for(const id of plan.nodes){
      current=id;
      if(id==='deliver'&&match==='equivalent'){run.nodeStates[id]='skipped';continue}
      run.nodeStates[id]='running';
      for(const a of bySubflow[id].actions){
        currentAction=a;
        let input:unknown={},output:unknown={},status:Trace['status']='succeeded';
        switch(a){
          case 'resource.find':input={selector:s.resourceId};output={resource};break;
          case 'resource.describe':input={resourceId:resource.id};output={type:resource.type,environment:resource.environment};break;
          case 'resource.normalize':input={resource};output={resourceId:resource.id};break;
          case 'metric.resolve':input={metric:s.metric};output={metric:s.metric,unit:'percent'};break;
          case 'metric.query':input={resourceId:s.resourceId,metric:s.metric};samples=fault==='no-data'?[]:[...fixtures.metrics[s.metric].samples];output={samples};break;
          case 'metric.validate':input={samples};if(!samples.length||samples.some(v=>!Number.isFinite(v)||v<0||v>100))throw Error('没有有效的合成样本，已停止，未创建规则。');output={valid:true,count:samples.length};break;
          case 'metric.coverage':input={resourceId:s.resourceId,metric:s.metric};output={coverage:'synthetic-only',count:samples.length};break;
          case 'rule.build':input=s;output={desired:{resourceId:s.resourceId,metric:s.metric,threshold:s.threshold,minutes:s.minutes}};break;
          case 'rule.preview':input={threshold:s.threshold,minutes:s.minutes,count:samples.length};output={valid:true,above:samples.filter(v=>v>s.threshold).length};break;
          case 'rule.find':{
            input={resourceId:s.resourceId,metric:s.metric};
            const found=existing();match=found?(equal(found,s)||s.goal==='inspect'?'equivalent':'conflict'):'missing';
            // A synthetic conflicting observation exercises the stop path without modifying the stored rule.
            if(fault==='conflict')match='conflict';
            output={match,rule:found??null,syntheticConflict:fault==='conflict'};
            evidence(id,a,input,output);
            if(match==='conflict')throw Error('配置冲突，已有规则保持原样，未执行覆盖。');
            if(s.goal==='inspect'&&match==='missing')throw Error('尚无规则，只检查路径不会创建规则。');
            continue;
          }
          case 'rule.create':{
            input={desired:s,match};if(match!=='missing'||s.goal!=='ensure')throw Error('写入条件不满足。');
            if(existing())throw Error('写入前发现规则变化，请重新对账。');
            const rule:Rule={id:`rule-${crypto.randomUUID()}`,resourceId:s.resourceId,metric:s.metric,threshold:s.threshold,minutes:s.minutes};
            rules.push(rule);run.writes++;
            if(fault==='timeout'){
              const recovered=existing();if(!recovered||!equal(recovered,s))throw Error('写入结果未知，停止重复写入。');
              status='recovered';output={rule:recovered,recovery:'模拟响应丢失后按资源与指标回查；没有重复创建'};
            }else output={rule};break;
          }
          case 'rule.read':input={resourceId:s.resourceId,metric:s.metric};run.rule=clone(existing());if(!run.rule)throw Error('回读没有找到规则。');output={rule:run.rule};break;
          case 'rule.compare':input={desired:s,actual:run.rule};if(!run.rule||(s.goal==='ensure'&&!equal(run.rule,s)))throw Error('回读配置与目标不一致。');output={verified:true,scope:s.goal==='inspect'?'只读配置':'目标配置一致'};break;
          case 'rule.evaluate':input={rule:run.rule,lastSample:samples.at(-1)};output={sampleAboveThreshold:samples.at(-1)!>run.rule!.threshold,scope:'仅单样本判断，未模拟持续窗口与通知'};break;
          case 'metric.dashboard':input={metric:s.metric,count:samples.length};run.dashboard={title:`${s.resourceId} · ${s.metric}`,unit:'percent',samples};output={dashboard:run.dashboard};break;
          default:throw Error(`未实现的动作：${a}`);
        }
        evidence(id,a,input,output,status);
      }
      run.nodeStates[id]='succeeded';
    }
    run.status='succeeded';run.outcome=s.goal==='observe'?'合成指标与面板已返回':s.goal==='inspect'?'只读检查完成':run.writes?'已创建，配置回读通过':'已复用，配置回读通过';
  } catch(error){
    run.status='blocked';run.gap=error instanceof Error?error.message:'执行停止';run.outcome='流程已停止';run.nodeStates[current]='blocked';
    evidence(current,currentAction,{spec:s},{error:run.gap},'blocked');
  }
  onEvent?.(clone(run));return run;
}
export function inspectAction(id:string) {
  const a=byAction[id];if(!a)throw Error('未知 Action');
  if(a.write)throw Error('写入动作通过完整 Workflow 验证前置条件后执行。');
  const state=freshOperations(),development=freshDevelopment();let result:Trace|undefined;
  for(const example of [examples[1],...examples.slice(4)]){
    const run=runWorkflow(parseIntent(example.intent),[],'none',undefined,state,development);
    result=run.events.find(e=>e.action===id&&e.status==='succeeded');if(result)break;
  }
  if(!result)throw Error('该动作需要流程上下文。');
  return {scope:'独立的合成沙盒，未修改当前规则、工单或资源',...result};
}
