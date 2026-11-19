import type {IncomingMessage,ServerResponse} from 'node:http';
import {SkillService} from './skill-service';
import type {InvokeRequest,SandboxState} from '../src/skill-types';

async function jsonBody(request:IncomingMessage){
  if(!request.headers['content-type']?.startsWith('application/json'))throw Error('仅接受 application/json。');
  const chunks:Buffer[]=[];let size=0;
  for await(const chunk of request){const bytes=Buffer.from(chunk);size+=bytes.length;if(size>2_000_000)throw Error('请求内容过大。');chunks.push(bytes)}
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
}

export function skillApi(service:SkillService){return async(request:IncomingMessage,response:ServerResponse,next?:()=>void)=>{
  if(!request.url?.startsWith('/api/skills')){next?.();return}
  const send=(status:number,value?:unknown)=>{response.statusCode=status;response.setHeader('Cache-Control','no-store');response.setHeader('Content-Type','application/json; charset=utf-8');response.end(value===undefined?undefined:JSON.stringify(value))};
  try{
    const base=`http://${request.headers.host??''}`,url=new URL(request.url,base);
    if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||(request.headers.origin&&request.headers.origin!==base)){send(403,{error:'Skill API 只允许本机同源调用。'});return}
    if(request.method==='GET'&&url.pathname==='/api/skills'){send(200,{skills:service.definitions});return}
    if(request.method==='GET'&&url.pathname==='/api/skills/definition'){send(200,await service.definition(url.searchParams.get('id')??''));return}
    if(request.method==='GET'&&url.pathname==='/api/skills/state'){
      const state=await service.snapshot();if(url.searchParams.get('after')===String(state.revision))send(204);else send(200,state);return;
    }
    if(request.method==='GET'&&url.pathname==='/api/skills/invocation'){
      const invocation=await service.invocation(url.searchParams.get('id')??'');send(invocation?200:404,invocation??{error:'未找到调用记录。'});return;
    }
    if(request.method==='POST'&&url.pathname==='/api/skills/invoke'){send(200,await service.invoke(await jsonBody(request) as InvokeRequest));return}
    if(request.method==='POST'&&['/api/skills/mysql/decision','/api/skills/mysql/evidence'].includes(url.pathname)){
      if(!service.mysql)throw Error('Temporal MySQL 未启用。');
      const body=await jsonBody(request) as {id?:unknown;decision?:unknown;comment?:unknown};
      if(!body||typeof body.id!=='string'||!/^[a-zA-Z0-9-]{1,100}$/.test(body.id))throw Error('调用 ID 无效。');
      if(url.pathname.endsWith('/decision'))await service.mysql.decide(body.id,body.decision,body.comment);
      else service.mysql.evidence(body.id);
      send(200,{invocation:await service.invocation(body.id),state:await service.snapshot()});return;
    }
    if(request.method==='POST'&&url.pathname==='/api/skills/reset'){await jsonBody(request);send(200,await service.reset());return}
    if(request.method==='POST'&&url.pathname==='/api/skills/import'){send(200,await service.importBrowser(await jsonBody(request) as Partial<SandboxState>));return}
    send(404,{error:'未知 Skill API。'});
  }catch(error){send(400,{error:error instanceof Error?error.message:'Skill API 失败。'})}
}}
