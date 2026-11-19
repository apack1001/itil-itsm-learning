import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
export const projectRoot=fileURLToPath(new URL('../../',import.meta.url));
export function temporalConfig(){
  const statePath=resolve(process.env.DEMO_STATE_FILE??resolve(projectRoot,'.runtime/skill-state.json'));
  const number=(key:string,fallback:number)=>{const value=Number(process.env[key]??fallback);if(!Number.isInteger(value)||value<1)throw Error(key+' 必须为正整数');return value};
  return {statePath,dbPath:resolve(process.env.DEMO_MYSQL_DB??resolve(dirname(statePath),'temporal-mysql.sqlite')),address:process.env.TEMPORAL_ADDRESS??'127.0.0.1:7233',namespace:process.env.TEMPORAL_NAMESPACE??'default',taskQueue:process.env.DEMO_TASK_QUEUE??('workflow-studio-mysql-v1-'+createHash('sha256').update(statePath).digest('hex').slice(0,10)),deliveryDelayMs:number('DEMO_DELIVERY_DELAY_MS',15_000),pollMs:number('DEMO_POLL_MS',3_000),approvalTimeoutMs:number('DEMO_APPROVAL_TIMEOUT_MS',86_400_000),deliveryTimeoutMs:number('DEMO_DELIVERY_TIMEOUT_MS',600_000),verificationTimeoutMs:number('DEMO_VERIFICATION_TIMEOUT_MS',300_000)};
}
