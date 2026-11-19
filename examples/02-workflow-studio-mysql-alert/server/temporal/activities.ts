import {ApplicationFailure,activityInfo} from '@temporalio/activity';
import type {MysqlStore} from './store';
import type {MysqlPhase} from '../../src/mysql-types';
export function mysqlActivities(store:MysqlStore,deliveryDelayMs:number){
  function business<T>(fn:()=>T):T {try{return fn()}catch(error){if(error instanceof Error&&'code' in error)throw error;throw ApplicationFailure.nonRetryable(error instanceof Error?error.message:String(error),'BusinessRule')}}
  return {
    phase:async(id:string,phase:MysqlPhase,detail:string)=>store.phase(id,phase,detail),
    preflight:async(id:string)=>business(()=>store.validate(id)),
    approval:async(id:string)=>store.decision(id)??null,
    submit:async(id:string)=>{
      const jobId=business(()=>store.submit(id,deliveryDelayMs));
      // Deliberately lose the acknowledgement after the durable business write.
      if(store.read(id).fault==='timeout'&&activityInfo().attempt===1)throw ApplicationFailure.retryable('模拟交付成功后响应丢失','LostAcknowledgement');
      return jobId;
    },
    delivery:async(id:string)=>business(()=>store.readDelivery(id)),
    verify:async(id:string)=>business(()=>store.verify(id)),
    finish:async(id:string,phase:'fulfilled'|'denied'|'failed',error?:string)=>store.finish(id,phase,error),
  };
}
export type MysqlActivities=ReturnType<typeof mysqlActivities>;
