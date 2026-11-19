#!/usr/bin/env node
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
const args=process.argv.slice(2),options={};let requestId;
const terminal=['succeeded','blocked','rejected','failed','denied'];
const exitStatus=invocation=>invocation.status==='succeeded'?0:terminal.includes(invocation.status)?2:3;
try{
  for(let i=0;i<args.length;i++){
    const name=args[i];
    if(['--list','--state','--help'].includes(name)){if(options[name])throw Error(`重复参数 ${name}`);options[name]=true;continue}
    if(!['--skill','--intent','--intent-file','--url','--status','--request-id','--fault','--approve','--deny','--comment','--evidence','--wait','--wait-seconds'].includes(name)||!args[i+1]||args[i+1].startsWith('--')||options[name])throw Error(`未知、重复或缺失参数：${name}`);
    options[name]=args[++i];
  }
  if(options['--help']){console.log('node invoke.mjs --skill SKILL_ID --intent TEXT [--request-id ID]\nnode invoke.mjs --list | --status CALL_ID | --state\nnode invoke.mjs --approve CALL_ID --comment 审批说明\nnode invoke.mjs --deny CALL_ID --comment 拒绝说明\nnode invoke.mjs --evidence CALL_ID\nnode invoke.mjs --wait CALL_ID [--wait-seconds 60]\n退出码：0 已成功/查询成功；2 阻断/失败/拒绝；3 已受理或仍在等待（不是履约成功）；1 调用错误。\n默认 http://127.0.0.1:4608；仅允许本机 HTTP。');process.exit(0)}
  const base=new URL(options['--url']??'http://127.0.0.1:4608');
  if(base.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(base.hostname)||base.username||base.password||base.search||base.hash||base.pathname!=='/')throw Error('只允许本机 HTTP Demo 地址。');
  const modes=['--list','--state','--status','--approve','--deny','--evidence','--wait'].filter(key=>options[key]);
  if(modes.length>1||(modes.length&&(options['--intent']||options['--intent-file']||options['--skill']||options['--fault']||options['--request-id'])))throw Error('请选择一个查询、审批或执行模式。');
  if(options['--comment']&&!options['--approve']&&!options['--deny'])throw Error('--comment 仅用于审批。');
  if(options['--wait-seconds']&&!options['--wait'])throw Error('--wait-seconds 仅用于等待。');
  let path,body;
  if(options['--list'])path='/api/skills';
  else if(options['--state'])path='/api/skills/state';
  else if(options['--status']||options['--wait']){requestId=options['--status']??options['--wait'];path=`/api/skills/invocation?id=${encodeURIComponent(requestId)}`}
  else if(options['--approve']||options['--deny']){requestId=options['--approve']??options['--deny'];path='/api/skills/mysql/decision';body={id:requestId,decision:options['--approve']?'approve':'deny',comment:options['--comment']}}
  else if(options['--evidence']){requestId=options['--evidence'];path='/api/skills/mysql/evidence';body={id:requestId}}
  else{
    if(!!options['--intent']===!!options['--intent-file'])throw Error('必须且只能提供 --intent 或 --intent-file。');
    const intent=options['--intent']??await readFile(options['--intent-file'],'utf8');requestId=options['--request-id']??`skill-${randomUUID()}`;
    path='/api/skills/invoke';body={intent,skillId:options['--skill']??'auto',source:'cli',requestId,fault:options['--fault']??'none'};
  }
  async function call(){const response=await fetch(new URL(path,base),{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:undefined,body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(30_000)});const result=await response.json();if(!response.ok)throw Error(result.error??`HTTP ${response.status}`);return result}
  let result=await call();
  if(options['--wait']){const seconds=Number(options['--wait-seconds']??60);if(!Number.isInteger(seconds)||seconds<1||seconds>600)throw Error('等待秒数必须为 1—600 的整数。');const deadline=Date.now()+seconds*1000;while(!terminal.includes(result.status)&&Date.now()<deadline){await new Promise(r=>setTimeout(r,1000));result=await call()}}
  if(result.invocation){const {state,invocation}=result;const durable=state.invocations.filter(i=>i.mysql);console.log(JSON.stringify({invocation,summary:{revision:state.revision,applications:state.development.applications.length,databases:new Set([...state.development.databases.map(d=>d.id),...durable.flatMap(i=>i.mysql.database?[i.mysql.database.id]:[])]).size,requests:state.development.requests.length+durable.length},viewer:new URL('/',base).href},null,2));process.exitCode=exitStatus(invocation)}
  else{console.log(JSON.stringify(result,null,2));if(result.status)process.exitCode=exitStatus(result)}
}catch(error){console.error(JSON.stringify({error:error.message,requestId,hint:'使用 npm run demo 启动 Temporal、Worker 和工作台。响应未知时查询 --status CALL_ID；重发复用 --request-id。'}));process.exitCode=1}
