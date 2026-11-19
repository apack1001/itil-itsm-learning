/** Runs real Temporal, API, worker and browser processes against isolated durable stores. */
import assert from 'node:assert/strict';
import {spawn,type ChildProcess} from 'node:child_process';
import {mkdtemp,writeFile} from 'node:fs/promises';
import {createWriteStream} from 'node:fs';
import {resolve} from 'node:path';
import {createServer} from 'node:net';
import {Client,Connection} from '@temporalio/client';
import {chromium} from '@playwright/test';
import {MysqlStore} from '../server/temporal/store';
import {projectRoot} from '../server/temporal/config';
import type {SkillInvocation} from '../src/skill-types';

const directory=await mkdtemp(resolve(projectRoot,'.runtime/temporal-validation-'));
const report:{name:string;passed:boolean}[]=[];const children=new Set<ChildProcess>();
let store:MysqlStore|undefined,connection:Connection|undefined;
const pause=(ms:number)=>new Promise(r=>setTimeout(r,ms));
async function freePort(){const server=createServer();await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));const port=(server.address() as {port:number}).port;await new Promise<void>(r=>server.close(()=>r()));return port}
const grpcPort=await freePort(),apiPort=await freePort();
const env={...process.env,DEMO_STATE_FILE:resolve(directory,'state.json'),DEMO_MYSQL_DB:resolve(directory,'business.sqlite'),DEMO_TASK_QUEUE:'mysql-test-'+Date.now(),TEMPORAL_ADDRESS:'127.0.0.1:'+grpcPort,DEMO_DELIVERY_DELAY_MS:'12000',DEMO_POLL_MS:'500',DEMO_APPROVAL_TIMEOUT_MS:'60000',DEMO_VERIFICATION_TIMEOUT_MS:'60000',DEMO_LEGACY_MYSQL:'0'};
const base='http://127.0.0.1:'+apiPort;const cli=resolve(projectRoot,'skills/workflow-sandbox/scripts/invoke.mjs');
function start(name:string,command:string,args:string[]){const log=createWriteStream(resolve(directory,name+'.log'),{flags:'a'});const child=spawn(command,args,{cwd:projectRoot,env,stdio:['ignore','pipe','pipe']});child.stdout!.pipe(log);child.stderr!.pipe(log);child.once('exit',()=>{children.delete(child);log.end()});children.add(child);return child}
async function stop(child:ChildProcess,signal:NodeJS.Signals='SIGKILL'){if(child.exitCode!==null||child.signalCode!==null)return;const done=new Promise<void>(r=>child.once('exit',()=>r()));child.kill(signal);await done}
async function until<T>(name:string,fn:()=>Promise<T|undefined>|T|undefined,timeout=45000):Promise<T>{const deadline=Date.now()+timeout;let last='';while(Date.now()<deadline){try{const result=await fn();if(result!==undefined&&result!==false)return result}catch(error){last=String(error)}await pause(150)}throw Error(name+' 超时 '+last)}
function pass(name:string){report.push({name,passed:true});console.log('PASS '+name)}
async function request(path:string,body?:unknown){const response=await fetch(base+'/api/skills'+path,{method:body===undefined?'GET':'POST',headers:body===undefined?undefined:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(5000)});const value=await response.json();if(!response.ok)throw Error(value.error);return value}
async function invoke(args:string[]){const child=spawn(process.execPath,[cli,'--url',base,...args],{cwd:projectRoot,env});let stdout='',stderr='';child.stdout.on('data',b=>stdout+=b);child.stderr.on('data',b=>stderr+=b);const code=await new Promise<number|null>(r=>child.on('exit',r));if(![0,2,3].includes(code??-1))throw Error(stderr);return {code,value:JSON.parse(stdout)}}
const launchServer=()=>start('temporal',process.env.TEMPORAL_CLI??resolve(projectRoot,'.runtime/bin/temporal'),['server','start-dev','--ip','127.0.0.1','--port',String(grpcPort),'--headless','--db-filename',resolve(directory,'temporal.db')]);
const launchApi=()=>start('api',process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port',String(apiPort),'--strictPort']);
const launchWorker=()=>start('worker',process.execPath,['--import','tsx','server/temporal/worker.ts']);
async function connectServer(){return until('Temporal frontend',async()=>{try{const c=await Connection.connect({address:env.TEMPORAL_ADDRESS,connectTimeout:1000});await c.workflowService.getSystemInfo({});return c}catch{return undefined}},30000)}
async function phase(id:string,target:string){return until(target,async()=>{const i:SkillInvocation=await request('/invocation?id='+id);if(i.mysql?.phase==='failed'&&target!=='failed')throw Error(i.error);return i.mysql?.phase===target?i:undefined})}
try{
  let server=launchServer();connection=await connectServer();let api=launchApi();await until('API ready',async()=>{await request('');return true});let worker=launchWorker();
  store=new MysqlStore(env.DEMO_MYSQL_DB);
  const app=await invoke(['--skill','demo-service-request','--intent','申请应用 lab-durable，使用 Node.js 模板。']);assert.equal(app.code,0);
  const args=['--skill','demo-service-request','--intent','为 lab-durable 申请 MySQL，存储 20 GiB。','--request-id','recovery-main','--fault','timeout'];
  const accepted=await invoke(args);assert.equal(accepted.code,3);const waiting=await phase('recovery-main','waiting_approval');assert.equal(store.jobs().length,0);pass('Skill 实际脚本异步受理，并在审批前停止交付');
  await stop(worker);await stop(api);api=launchApi();await until('API restarted',async()=>{await request('');return true});
  const retry=await invoke(args);assert.equal(retry.value.invocation.mysql.workflowId,waiting.mysql!.workflowId);assert.equal(retry.value.invocation.mysql.runId,waiting.mysql!.runId);
  const approved=await invoke(['--approve','recovery-main','--comment','批准恢复验证']);assert.equal(approved.code,3);
  await invoke(['--approve','recovery-main','--comment','批准恢复验证']);const conflicting=await invoke(['--deny','recovery-main','--comment','覆盖决定']).catch(e=>e);assert.ok(conflicting instanceof Error);assert.equal(store.jobs().length,0);pass('Worker 离线与 API 重启期间，审批决定持久化且不能被相反决定覆盖');
  await connection.close();connection=undefined;await stop(server);server=launchServer();connection=await connectServer();worker=launchWorker();
  await until('external job committed',()=>store!.jobs().length===1?true:undefined);
  await stop(worker);assert.equal(store.jobs().length,1);pass('交付写入后强制终止 Worker，业务任务已持久化');
  worker=launchWorker();const done=await phase('recovery-main','fulfilled');assert.equal(store.jobs().length,1);assert.equal(done.mysql!.runId,waiting.mysql!.runId);assert.ok(done.mysql!.evidence?.complete);assert.equal(done.mysql!.evidence?.source,'demo-observability');
  const exact=await invoke(args);assert.equal(exact.code,0);assert.equal(exact.value.invocation.mysql.database.id,done.mysql!.database!.id);pass('Temporal SQLite 与 Worker 重启后恢复同一 Run，只交付一个实例并完成验收');
  const client=new Client({connection});const handle=client.workflow.getHandle(done.mysql!.workflowId);assert.equal((await handle.result() as {status:string}).status,'fulfilled');
  const history=await handle.fetchHistory();assert.ok((history.events??[]).length>10);await writeFile(resolve(directory,'recovery-history.json'),JSON.stringify(history,null,2));pass('真实 Temporal 历史和最终 Workflow 结果已回读');
  await invoke(['--skill','demo-service-request','--intent','为 lab-durable 申请 MySQL，存储 20 GiB。','--request-id','deny-case']);await phase('deny-case','waiting_approval');await invoke(['--deny','deny-case','--comment','本次不批准']);await phase('deny-case','denied');assert.equal(store.jobs().length,1);pass('审批拒绝到达终态，不提交交付');
  await invoke(['--skill','demo-service-request','--intent','为 lab-durable 申请 MySQL，存储 20 GiB。','--request-id','evidence-case','--fault','no-data']);await phase('evidence-case','waiting_approval');await invoke(['--approve','evidence-case','--comment','批准验收演示']);const missing=await phase('evidence-case','waiting_verification');assert.equal(missing.mysql!.evidence?.complete,false);assert.ok(missing.mysql!.database);
  const browser=await chromium.launch({headless:true});try{
    const page=await browser.newPage({viewport:{width:1440,height:1100}});const browserErrors:string[]=[];page.on('pageerror',e=>browserErrors.push(e.message));await page.goto(base);
    const panel=page.getByLabel('Temporal MySQL 持久流程');await panel.waitFor();await until('visible evidence gap',async()=>/等待验收证据/.test(await panel.innerText())?true:undefined);
    await page.getByRole('button',{name:'补充模拟观测数据',exact:true}).click();await phase('evidence-case','fulfilled');
    await page.reload();await until('visible fulfillment',async()=>/已履约/.test(await panel.innerText())?true:undefined);await panel.screenshot({path:resolve(directory,'workflow-desktop.png')});
    await page.setViewportSize({width:390,height:844});await page.reload();await panel.waitFor();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await panel.screenshot({path:resolve(directory,'workflow-mobile.png')});assert.deepEqual(browserErrors,[]);
  }finally{await browser.close()}
  assert.equal(store.jobs().length,1);pass('no_data 保持待验收；页面补充模拟证据后履约，刷新与移动布局可用');
  const invalid=await invoke(['--skill','demo-service-request','--intent','为 lab-missing 申请 MySQL，存储 20 GiB。','--request-id','missing-app']);assert.equal(invalid.code,3);await phase('missing-app','failed');assert.equal(store.jobs().length,1);pass('缺少应用时在交付前失败');
  console.log('REPORT '+directory);
}catch(error){report.push({name:String(error),passed:false});console.error(error);console.error('日志目录：'+directory);process.exitCode=1}
finally{await connection?.close();await Promise.all([...children].map(c=>stop(c)));store?.close();await writeFile(resolve(directory,'report.json'),JSON.stringify({at:new Date().toISOString(),report},null,2)+'\n')}
