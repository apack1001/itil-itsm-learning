import type {SandboxState} from './skill-types';

export async function skillRequest<T>(path:string,body?:unknown):Promise<T>{
  const response=await fetch(`/api/skills${path}`,{method:body===undefined?'GET':'POST',headers:body===undefined?undefined:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  if(response.status===204)return null as T;
  const contentType=response.headers.get('content-type')??'';
  if(!contentType.includes('application/json'))throw Error('Skill API 未连接，请使用 npm run dev 或 npm run preview 启动 Demo。');
  const value=await response.json();if(!response.ok)throw Error(value.error??'Skill 调用失败。');return value as T;
}
export const getSharedState=(revision=-1)=>skillRequest<SandboxState|null>(`/state?after=${revision}`);
