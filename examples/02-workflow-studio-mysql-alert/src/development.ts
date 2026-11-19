import fixtures from '../materials/development.json';
import {bySubflow} from './catalog';
import type {Fault,Plan,Run,Trace} from './engine';

interface AppTarget {appName:string; environment:'sandbox'}
export type ApplicationRequestSpec=AppTarget & {goal:'request-app'};
export type MysqlRequestSpec=AppTarget & {goal:'request-mysql';storageGiB:number};
export type DevelopmentSpec=ApplicationRequestSpec|MysqlRequestSpec|(AppTarget & {goal:'build'|'release';revision:'v1'|'v2'})|(AppTarget & {goal:'rollback'});
export type DevelopmentGoal=DevelopmentSpec['goal'];
type Source=typeof fixtures.sources[number];
type Template=typeof fixtures.template;
type Policy=typeof fixtures.policy;
export interface Receipt {kind:'application'|'mysql';id:string;verified:true}
export interface ServiceRequest {id:string;spec:ApplicationRequestSpec|MysqlRequestSpec;requester:string;approval:'catalog-approved';status:'submitted'|'fulfilled';delivery:Receipt|null}
export interface Application {id:string;name:string;owner:string;team:string;templateId:string;runtime:string}
export interface Repository {id:string;appId:string;url:string;branch:string}
export interface Environment {id:string;appId:string;name:'sandbox';activeDeploymentId:string|null}
export interface Pipeline {id:string;appId:string;repositoryId:string;environmentId:string;stages:string[]}
export interface Build {id:string;appId:string;pipelineId:string;source:Source;status:'succeeded'|'failed';stages:{name:string;status:'passed'|'failed'|'skipped'}[]}
export interface Artifact {id:string;appId:string;buildId:string;revision:string;commit:string;digest:string;image:string}
export interface MysqlInstance {id:string;appId:string;requestId:string;environment:'sandbox';status:'ready';engine:'MySQL';version:string;vcpus:2;memoryGiB:4;storageGiB:number;endpoint:string}
export interface Deployment {id:string;appId:string;environmentId:string;artifactId:string;revision:string;kind:'release'|'rollback';status:'succeeded'|'failed';health:'healthy'|'unhealthy';previousDeploymentId:string|null}
export interface DevelopmentState {requests:ServiceRequest[];applications:Application[];repositories:Repository[];environments:Environment[];pipelines:Pipeline[];databases:MysqlInstance[];builds:Build[];artifacts:Artifact[];deployments:Deployment[]}
export interface DevelopmentOutput {request?:ServiceRequest;policy?:Policy;application?:Application;repository?:Repository;environment?:Environment;pipeline?:Pipeline;database?:MysqlInstance;build?:Build;artifact?:Artifact;deployment?:Deployment;quota?:{maxInstances:number;usedInstances:number;totalStorageGiB:number;usedStorageGiB:number;additionalStorageGiB:number}}
export const DEVELOPMENT_GOALS=['request-app','request-mysql','build','release','rollback'] as const;
const validName=(name:string)=>typeof name==='string'&&/^lab-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)&&name.length<=32;
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const copy=structuredClone;

export function freshDevelopment():DevelopmentState {return {requests:[],applications:[],repositories:[],environments:[],pipelines:[],databases:[],builds:[],artifacts:[],deployments:[]}}

export function parseDevelopmentIntent(text:string):DevelopmentSpec|undefined {
  const s=text.replace(/\s/g,'').replace(/，/g,',').replace(/[。.!！]$/,'');
  let match:RegExpMatchArray|null;
  if((match=s.match(/^申请应用(lab-[a-z0-9-]+),使用Node\.js模板$/i)))return {goal:'request-app',appName:match[1].toLowerCase(),environment:'sandbox'};
  if((match=s.match(/^为(lab-[a-z0-9-]+)申请MySQL,存储(\d+)GiB$/i)))return {goal:'request-mysql',appName:match[1].toLowerCase(),environment:'sandbox',storageGiB:Number(match[2])};
  if((match=s.match(/^构建应用(lab-[a-z0-9-]+)的(v[12])$/i)))return {goal:'build',appName:match[1].toLowerCase(),environment:'sandbox',revision:match[2].toLowerCase() as 'v1'|'v2'};
  if((match=s.match(/^发布应用(lab-[a-z0-9-]+)的(v[12])到测试环境$/i)))return {goal:'release',appName:match[1].toLowerCase(),environment:'sandbox',revision:match[2].toLowerCase() as 'v1'|'v2'};
  if((match=s.match(/^回滚应用(lab-[a-z0-9-]+)到上一版本$/i)))return {goal:'rollback',appName:match[1].toLowerCase(),environment:'sandbox'};
}

export function validateDevelopmentSpec(spec:DevelopmentSpec) {
  if(!DEVELOPMENT_GOALS.includes(spec.goal)||!validName(spec.appName)||spec.environment!=='sandbox')throw Error('研发演示仅支持 lab- 开头的应用和测试环境。');
  const fields=['goal','appName','environment'];
  if(spec.goal==='request-mysql'){
    fields.push('storageGiB');
    if(!Number.isInteger(spec.storageGiB)||spec.storageGiB<20||spec.storageGiB>100||spec.storageGiB%10!==0)throw Error('MySQL 存储须为 20—100 GiB，且为 10 的整数倍。');
  }
  if(spec.goal==='build'||spec.goal==='release'){
    fields.push('revision');if(!fixtures.sources.some(s=>s.revision===spec.revision))throw Error('仅支持合成版本 v1 或 v2。');
  }
  if(Object.keys(spec).some(k=>!fields.includes(k)))throw Error('研发计划包含未支持的参数。');
}

export function restoreDevelopment(value:unknown):DevelopmentState {
  if(!value||typeof value!=='object')return freshDevelopment();
  const s=value as DevelopmentState;
  try{
    const keys=Object.keys(freshDevelopment()) as (keyof DevelopmentState)[];
    for(const key of keys){
      const rows=s[key];if(!Array.isArray(rows)||rows.some(r=>!r||typeof r.id!=='string')||new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('无效对象');
    }
    const app=(id:string)=>s.applications.find(a=>a.id===id);
    if(s.applications.some(a=>!validName(a.name)||a.owner!==fixtures.developer.id||a.team!==fixtures.developer.team||a.templateId!==fixtures.template.id||a.runtime!==fixtures.template.runtime))throw Error('应用无效');
    if(new Set(s.applications.map(a=>a.name)).size!==s.applications.length)throw Error('应用重复');
    for(const r of s.requests){
      if(!r.spec||!['request-app','request-mysql'].includes(r.spec.goal))throw Error('申请类型无效');validateDevelopmentSpec(r.spec);
      if(r.requester!==fixtures.developer.id||r.approval!=='catalog-approved'||!['submitted','fulfilled'].includes(r.status))throw Error('申请状态无效');
      if(r.status==='fulfilled'){
        const d=r.delivery;if(!d||d.verified!==true)throw Error('缺少交付');
        if(r.spec.goal==='request-app'?(d.kind!=='application'||app(d.id)?.name!==r.spec.appName):(d.kind!=='mysql'||!s.databases.some(db=>db.id===d.id&&db.requestId===r.id&&app(db.appId)?.name===r.spec.appName)))throw Error('交付关联无效');
      }else if(r.delivery!==null)throw Error('申请交付状态无效');
    }
    if(new Set(s.requests.map(r=>`${r.spec.goal}:${r.spec.appName}`)).size!==s.requests.length)throw Error('重复申请');
    if(s.repositories.some(r=>!app(r.appId)||r.url!==`https://git.example/lab/${app(r.appId)!.name}`||r.branch!==fixtures.template.branch))throw Error('仓库无效');
    if(s.environments.some(e=>!app(e.appId)||e.name!=='sandbox'||!(e.activeDeploymentId===null||typeof e.activeDeploymentId==='string')))throw Error('环境无效');
    if(s.pipelines.some(p=>!app(p.appId)||!s.repositories.some(r=>r.id===p.repositoryId&&r.appId===p.appId)||!s.environments.some(e=>e.id===p.environmentId&&e.appId===p.appId)||!same(p.stages,fixtures.template.stages)))throw Error('流水线无效');
    if(s.databases.some(d=>!app(d.appId)||!s.requests.some(r=>r.id===d.requestId&&r.spec.goal==='request-mysql'&&r.spec.appName===app(d.appId)!.name&&r.spec.storageGiB===d.storageGiB)||d.environment!=='sandbox'||d.status!=='ready'||d.engine!=='MySQL'||d.version!==fixtures.mysql.version||d.vcpus!==2||d.memoryGiB!==4||d.endpoint!==`mysql-${app(d.appId)!.name}.example`))throw Error('数据库无效');
    for(const rows of [s.repositories,s.environments,s.pipelines,s.databases])if(new Set(rows.map(r=>r.appId)).size!==rows.length)throw Error('重复交付');
    if(s.builds.some(b=>!app(b.appId)||!s.pipelines.some(p=>p.id===b.pipelineId&&p.appId===b.appId)||!fixtures.sources.some(src=>same(src,b.source))||!['succeeded','failed'].includes(b.status)||!Array.isArray(b.stages)||b.stages.length!==3||b.stages.some((st,i)=>st.name!==fixtures.template.stages[i]||!['passed','failed','skipped'].includes(st.status))||(b.status==='succeeded'&&b.stages.some(st=>st.status!=='passed'))))throw Error('构建无效');
    if(s.artifacts.some(a=>!s.builds.some(b=>b.id===a.buildId&&b.appId===a.appId&&b.status==='succeeded'&&b.source.commit===a.commit&&b.source.revision===a.revision&&b.source.digest===a.digest)||a.image!==`registry.example/${app(a.appId)?.name}@${a.digest}`))throw Error('制品无效');
    if(s.deployments.some(d=>!s.environments.some(e=>e.id===d.environmentId&&e.appId===d.appId)||!s.artifacts.some(a=>a.id===d.artifactId&&a.appId===d.appId&&a.revision===d.revision)||!['release','rollback'].includes(d.kind)||!['succeeded','failed'].includes(d.status)||d.health!==(d.status==='succeeded'?'healthy':'unhealthy')||!(d.previousDeploymentId===null||s.deployments.some(p=>p.id===d.previousDeploymentId&&p.id!==d.id&&p.appId===d.appId&&p.environmentId===d.environmentId&&p.status==='succeeded'))))throw Error('发布无效');
    if(s.environments.some(e=>e.activeDeploymentId!==null&&!s.deployments.some(d=>d.id===e.activeDeploymentId&&d.environmentId===e.id&&d.status==='succeeded')))throw Error('运行版本无效');
    return copy(s);
  }catch{return freshDevelopment()}
}

function nextId(prefix:string,records:{id:string}[]) {
  let n=1;while(records.some(r=>r.id===`${prefix}-LAB-${String(n).padStart(4,'0')}`))n++;
  return `${prefix}-LAB-${String(n).padStart(4,'0')}`;
}

export function runDevelopment(plan:Plan,state:DevelopmentState,fault:Fault,onEvent?:(run:Run)=>void):Run {
  const spec=plan.spec;if(!('appName' in spec))throw Error('缺少研发计划。');
  const permitted:Record<DevelopmentGoal,Fault[]>={'request-app':['none'],'request-mysql':['none','quota-exceeded'],build:['none','build-failed'],release:['none','deploy-failed'],rollback:['none']};
  if(!permitted[spec.goal].includes(fault))throw Error('该演示条件不适用于当前研发流程，请选择相应的申请、构建或发布场景。');
  const run:Run={id:`run-${crypto.randomUUID()}`,plan:copy(plan),status:'running',events:[],nodeStates:{},outcome:'',writes:0,development:{},limits:['申请、构建、制品与发布均为本地合成记录，没有调用云平台或 Git 服务。','标准目录准入只用于教学；不代表真实审批、真实测试结果或部署授权。','MySQL 仅返回合成规格与 .example 端点，不生成凭据。']};
  const result=run.development!;
  let request:ServiceRequest|undefined,application:Application|undefined,repository:Repository|undefined,environment:Environment|undefined,pipeline:Pipeline|undefined,database:MysqlInstance|undefined,build:Build|undefined,artifact:Artifact|undefined,deployment:Deployment|undefined;
  let policy:Policy|undefined,template:Template|undefined,source:Source|undefined,receipt:Receipt|undefined,quality:{passed:true;testCount:number}|undefined;
  let current='',currentAction='',input:unknown={};
  const event=(output:unknown,status:Trace['status']='succeeded')=>{run.events.push({subflow:current,action:currentAction,input:copy(input),output:copy(output),status});onEvent?.(copy(run))};
  const need=<T>(value:T|undefined,message:string):T=>{if(!value)throw Error(message);return value};
  const app=()=>need(application,'请先运行“申请应用”，再申请资源、构建或发布。');
  const env=()=>need(environment,'应用缺少测试环境，请重新运行“申请应用”。');
  const applicationReceipt=()=>{
    const a=app();repository=need(state.repositories.find(r=>r.appId===a.id),'缺少代码仓库，应用尚未完整交付。');
    environment=need(state.environments.find(e=>e.appId===a.id),'缺少测试环境，应用尚未完整交付。');
    pipeline=need(state.pipelines.find(p=>p.appId===a.id&&p.repositoryId===repository!.id&&p.environmentId===environment!.id),'缺少流水线，应用尚未完整交付。');
    return {kind:'application',id:a.id,verified:true} as const;
  };
  const checkQuota=()=>{
    if(spec.goal!=='request-mysql')throw Error('缺少 MySQL 申请规格。');
    const existing=state.databases.find(d=>d.appId===app().id);
    if(existing&&existing.storageGiB!==spec.storageGiB)throw Error('已有 MySQL 与申请规格冲突，未覆盖或创建新实例。');
    const quota={maxInstances:fixtures.mysql.maxInstances,usedInstances:state.databases.length,totalStorageGiB:fixtures.mysql.totalStorageGiB,usedStorageGiB:state.databases.reduce((n,d)=>n+d.storageGiB,0),additionalStorageGiB:existing?0:spec.storageGiB};
    result.quota=quota;
    if(!existing&&(fault==='quota-exceeded'||quota.usedInstances>=quota.maxInstances||quota.usedStorageGiB+quota.additionalStorageGiB>quota.totalStorageGiB))throw Error('MySQL 配额不足，未开通实例。请调整申请规格或处理配额。');
    return quota;
  };
  try{
    for(const id of plan.nodes){
      current=id;run.nodeStates[id]='running';
      for(const action of bySubflow[id].actions){
        currentAction=action;input={};let output:unknown={};
        switch(action){
          case 'request.policy':
            input={spec};if(spec.goal!=='request-app'&&spec.goal!=='request-mysql')throw Error('该流程不能登记服务申请。');
            policy=copy(fixtures.policy);result.policy=policy;output={policy};break;
          case 'request.ensure':{
            input={spec,policy};if((spec.goal!=='request-app'&&spec.goal!=='request-mysql')||!policy)throw Error('申请缺少目录准入证据。');
            request=state.requests.find(r=>r.spec.goal===spec.goal&&r.spec.appName===spec.appName);const reused=!!request;
            if(request&&!same(request.spec,spec))throw Error('申请规格冲突，保留原申请，未重复交付。');
            if(!request){request={id:nextId('REQ',state.requests),spec:copy(spec),requester:fixtures.developer.id,approval:'catalog-approved',status:'submitted',delivery:null};state.requests.push(request);run.writes++}
            result.request=copy(request);output={request,reused};break;
          }
          case 'template.resolve':input={templateId:fixtures.template.id};template=copy(fixtures.template);output={template};break;
          case 'application.ensure':{
            input={appName:spec.appName,requestId:request?.id,template};
            if(request?.spec.goal!=='request-app'||request.approval!=='catalog-approved'||!template)throw Error('缺少已准入的应用申请或模板。');
            application=state.applications.find(a=>a.name===spec.appName);const reused=!!application;
            if(application&&(application.templateId!==template.id||application.owner!==fixtures.developer.id))throw Error('应用模板或归属冲突，未覆盖。');
            if(!application){application={id:nextId('APP',state.applications),name:spec.appName,owner:fixtures.developer.id,team:fixtures.developer.team,templateId:template.id,runtime:template.runtime};state.applications.push(application);run.writes++}
            result.application=copy(application);output={application,reused};break;
          }
          case 'application.find':input={appName:spec.appName};application=state.applications.find(a=>a.name===spec.appName);result.application=copy(app());output={application};break;
          case 'repository.ensure':{
            input={appId:app().id,template};if(!template)throw Error('缺少应用模板。');
            repository=state.repositories.find(r=>r.appId===app().id);const reused=!!repository;
            if(!repository){repository={id:nextId('REPO',state.repositories),appId:app().id,url:`https://git.example/lab/${app().name}`,branch:template.branch};state.repositories.push(repository);run.writes++}
            result.repository=copy(repository);output={repository,reused};break;
          }
          case 'repository.read':input={appId:app().id};repository=need(state.repositories.find(r=>r.appId===app().id),'缺少代码仓库，请重新运行“申请应用”。');result.repository=copy(repository);output={repository};break;
          case 'environment.ensure':{
            input={appId:app().id};environment=state.environments.find(e=>e.appId===app().id);const reused=!!environment;
            if(!environment){environment={id:nextId('ENV',state.environments),appId:app().id,name:'sandbox',activeDeploymentId:null};state.environments.push(environment);run.writes++}
            result.environment=copy(environment);output={environment,reused};break;
          }
          case 'environment.read':input={appId:app().id};environment=need(state.environments.find(e=>e.appId===app().id),'缺少测试环境，请重新运行“申请应用”。');result.environment=copy(environment);output={environment};break;
          case 'pipeline.ensure':{
            input={appId:app().id,repositoryId:repository?.id,environmentId:environment?.id};if(!repository||!environment)throw Error('流水线缺少仓库或环境。');
            pipeline=state.pipelines.find(p=>p.appId===app().id);const reused=!!pipeline;
            if(pipeline&&(pipeline.repositoryId!==repository.id||pipeline.environmentId!==environment.id))throw Error('已有流水线关联冲突。');
            if(!pipeline){pipeline={id:nextId('PIPE',state.pipelines),appId:app().id,repositoryId:repository.id,environmentId:environment.id,stages:[...template!.stages]};state.pipelines.push(pipeline);run.writes++}
            result.pipeline=copy(pipeline);output={pipeline,reused};break;
          }
          case 'pipeline.read':input={appId:app().id};pipeline=need(state.pipelines.find(p=>p.appId===app().id&&p.repositoryId===repository?.id&&p.environmentId===environment?.id),'缺少匹配的 CI/CD 流水线，请重新运行“申请应用”。');result.pipeline=copy(pipeline);output={pipeline};break;
          case 'application.read':
            input={appId:app().id};receipt=applicationReceipt();result.repository=copy(repository);result.environment=copy(environment);result.pipeline=copy(pipeline);output={application:app(),repository,environment,pipeline,receipt};break;
          case 'mysql.quota':input={appId:app().id,storageGiB:spec.goal==='request-mysql'?spec.storageGiB:undefined};output={quota:checkQuota()};break;
          case 'mysql.ensure':{
            if(spec.goal!=='request-mysql')throw Error('缺少 MySQL 申请。');input={appId:app().id,requestId:request?.id,storageGiB:spec.storageGiB};
            if(request?.spec.goal!=='request-mysql'||request.approval!=='catalog-approved'||request.spec.appName!==app().name)throw Error('缺少已准入的 MySQL 申请。');
            checkQuota();database=state.databases.find(d=>d.appId===app().id);const reused=!!database;
            if(!database){database={id:nextId('MYSQL',state.databases),appId:app().id,requestId:request.id,environment:'sandbox',status:'ready',engine:'MySQL',version:fixtures.mysql.version,vcpus:2,memoryGiB:4,storageGiB:spec.storageGiB,endpoint:`mysql-${app().name}.example`};state.databases.push(database);run.writes++}
            result.database=copy(database);output={database,reused};break;
          }
          case 'mysql.read':{
            input={databaseId:database?.id,appId:app().id,storageGiB:spec.goal==='request-mysql'?spec.storageGiB:undefined};
            const actual=state.databases.find(d=>d.id===database?.id);
            if(spec.goal!=='request-mysql'||!actual||actual.appId!==app().id||actual.requestId!==request?.id||actual.storageGiB!==spec.storageGiB||actual.status!=='ready')throw Error('MySQL 回读与申请不一致。');
            receipt={kind:'mysql',id:actual.id,verified:true};result.database=copy(actual);output={database:actual,receipt};break;
          }
          case 'request.complete':
            input={requestId:request?.id,receipt};if(!request||!receipt?.verified)throw Error('缺少申请或交付回读凭据，不能完成申请。');
            if(request.status!=='fulfilled'){request.status='fulfilled';request.delivery=copy(receipt);run.writes++}
            result.request=copy(request);output={request};break;
          case 'request.read':{
            input={requestId:request?.id,receipt};const actual=state.requests.find(r=>r.id===request?.id);
            if(!actual||actual.status!=='fulfilled'||!same(actual.delivery,receipt))throw Error('申请履约回读不一致。');result.request=copy(actual);output={request:actual,verified:true};break;
          }
          case 'source.resolve':
            input={repositoryId:repository?.id,revision:'revision' in spec?spec.revision:undefined};
            if(!repository||!('revision' in spec))throw Error('缺少仓库或目标版本。');source=need(fixtures.sources.find(s=>s.revision===spec.revision),'未知源码版本。');output={source};break;
          case 'ci.build':{
            input={pipelineId:pipeline?.id,source};if(!pipeline||!source)throw Error('缺少流水线或源码版本。');
            build=state.builds.find(b=>b.pipelineId===pipeline!.id&&b.source.commit===source!.commit&&b.status==='succeeded');const reused=!!build;
            if(!build){const failed=fault==='build-failed';build={id:nextId('BUILD',state.builds),appId:app().id,pipelineId:pipeline.id,source:copy(source),status:failed?'failed':'succeeded',stages:pipeline.stages.map((name,i)=>({name,status:failed&&i===1?'failed':failed&&i===2?'skipped':'passed'}))};state.builds.push(build);run.writes++}
            result.build=copy(build);output={build,reused};break;
          }
          case 'ci.quality':
            input={buildId:build?.id};if(!build||build.status!=='succeeded'||build.stages.some(s=>s.status!=='passed'))throw Error('CI 测试门禁未通过，未生成制品，也不能发布该版本。');
            quality={passed:true,testCount:build.source.testCount};output={quality};break;
          case 'artifact.publish':{
            input={buildId:build?.id,quality};if(!build||build.status!=='succeeded'||!quality?.passed)throw Error('构建未通过门禁，不能登记制品。');
            artifact=state.artifacts.find(a=>a.appId===app().id&&a.commit===build!.source.commit);const reused=!!artifact;
            if(!artifact){artifact={id:nextId('ART',state.artifacts),appId:app().id,buildId:build.id,revision:build.source.revision,commit:build.source.commit,digest:build.source.digest,image:`registry.example/${app().name}@${build.source.digest}`};state.artifacts.push(artifact);run.writes++}
            result.artifact=copy(artifact);output={artifact,reused};break;
          }
          case 'artifact.read':
            input={appId:app().id,source};if(!source)throw Error('缺少目标源码版本。');
            artifact=state.artifacts.find(a=>a.appId===app().id&&a.commit===source!.commit);
            if(!artifact||artifact.digest!==source.digest||!state.builds.some(b=>b.id===artifact!.buildId&&b.status==='succeeded'&&b.appId===app().id&&b.source.commit===source!.commit))throw Error('目标版本尚无合格制品，请先成功构建该版本。');
            result.artifact=copy(artifact);output={artifact,verified:true};break;
          case 'cd.deploy':{
            input={appId:app().id,environmentId:env().id,artifactId:artifact?.id};if(!artifact)throw Error('缺少已验收制品。');
            const active=state.deployments.find(d=>d.id===env().activeDeploymentId);
            const reused=active?.artifactId===artifact.id&&active.status==='succeeded';
            if(reused)deployment=active;
            else{
              const failed=fault==='deploy-failed';deployment={id:nextId('DEP',state.deployments),appId:app().id,environmentId:env().id,artifactId:artifact.id,revision:artifact.revision,kind:'release',status:failed?'failed':'succeeded',health:failed?'unhealthy':'healthy',previousDeploymentId:active?.id??null};
              state.deployments.push(deployment);run.writes++;
              if(!failed){env().activeDeploymentId=deployment.id;run.writes++}
            }
            result.deployment=copy(deployment);result.environment=copy(env());output={deployment,reused};break;
          }
          case 'cd.rollback':{
            input={appId:app().id,environmentId:env().id};const active=need(state.deployments.find(d=>d.id===env().activeDeploymentId),'当前环境尚无成功发布，无法回滚。');
            const reused=active.kind==='rollback';
            if(reused)deployment=active;
            else{
              const previous=need(state.deployments.find(d=>d.id===active.previousDeploymentId&&d.status==='succeeded'&&d.environmentId===env().id),'尚无上一成功版本；请先构建并发布 v1、v2，再回滚。');
              artifact=need(state.artifacts.find(a=>a.id===previous.artifactId&&a.appId===app().id),'上一版本制品缺失，不能回滚。');
              deployment={id:nextId('DEP',state.deployments),appId:app().id,environmentId:env().id,artifactId:artifact.id,revision:artifact.revision,kind:'rollback',status:'succeeded',health:'healthy',previousDeploymentId:active.id};
              state.deployments.push(deployment);env().activeDeploymentId=deployment.id;run.writes+=2;
            }
            result.artifact=copy(state.artifacts.find(a=>a.id===deployment!.artifactId));result.deployment=copy(deployment);result.environment=copy(env());output={deployment,reused};break;
          }
          case 'cd.verify':{
            input={deploymentId:deployment?.id,environmentId:env().id};const actual=state.deployments.find(d=>d.id===deployment?.id);
            if(!actual||actual.status!=='succeeded'||actual.health!=='healthy'||env().activeDeploymentId!==actual.id)throw Error('发布健康检查未通过，当前运行版本保持不变；修复后可重试。');
            if(!state.artifacts.some(a=>a.id===actual.artifactId&&a.appId===app().id&&a.revision===actual.revision))throw Error('运行版本缺少一致的制品证据。');
            result.deployment=copy(actual);result.environment=copy(env());output={deployment:actual,environment:env(),verified:true};break;
          }
          default:throw Error(`未实现的研发动作：${action}`);
        }
        event(output);
      }
      run.nodeStates[id]='succeeded';
    }
    run.status='succeeded';
    const outcomes:Record<DevelopmentGoal,string>={'request-app':run.writes?'应用工作空间已交付，申请验收通过':'应用工作空间已复用，申请验收通过','request-mysql':run.writes?'MySQL 已交付，申请验收通过':'MySQL 已复用，申请验收通过',build:run.writes?'应用构建通过，制品回读通过':'成功构建与制品已复用',release:run.writes?'应用已发布到测试环境，版本回读通过':'测试环境已运行目标版本',rollback:run.writes?'已回滚上一成功版本，回读通过':'回滚结果已复用，未重复切换'};
    run.outcome=outcomes[spec.goal];
  }catch(error){run.status='blocked';run.gap=error instanceof Error?error.message:'研发流程停止';run.outcome='流程已停止';run.nodeStates[current]='blocked';event({error:run.gap},'blocked')}
  onEvent?.(copy(run));return run;
}
