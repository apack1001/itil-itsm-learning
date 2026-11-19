import {proxyActivities,defineSignal,setHandler,condition,sleep} from '@temporalio/workflow';
import type {MysqlActivities} from './activities';
import type {MysqlWorkflowInput} from '../../src/mysql-types';

export const approvalChanged=defineSignal('approvalChanged');
const activities=proxyActivities<MysqlActivities>({startToCloseTimeout:'10 seconds',retry:{initialInterval:'1 second',maximumInterval:'5 seconds',maximumAttempts:5}});
// Version 1: never perform filesystem, network, LLM, or business writes in workflow code.
export async function mysqlRequestV1(input:MysqlWorkflowInput){
  const id=input.invocationId;let notified=false;
  setHandler(approvalChanged,()=>{notified=true});
  try{
    await activities.phase(id,'validating','校验应用、规格与配额。');
    await activities.preflight(id);
    await activities.phase(id,'waiting_approval','等待显式审批；会话与 Worker 可离线。');
    const approvalDeadline=Date.now()+input.approvalTimeoutMs;
    let approval=await activities.approval(id);
    while(!approval){
      const remaining=approvalDeadline-Date.now();if(remaining<=0)throw Error('审批等待超时，未交付资源。');
      await condition(()=>notified,Math.min(remaining,30_000));notified=false;
      approval=await activities.approval(id);
    }
    if(approval.decision==='deny'){await activities.finish(id,'denied','审批拒绝：'+approval.comment);return {status:'denied' as const}}
    await activities.phase(id,'provisioning','按业务幂等键提交交付任务。');
    const jobId=await activities.submit(id);
    await activities.phase(id,'waiting_delivery','等待模拟平台任务 '+jobId+'；恢复后继续回读原任务。');
    const deliveryDeadline=Date.now()+input.deliveryTimeoutMs;
    while(!await activities.delivery(id)){
      if(Date.now()>=deliveryDeadline)throw Error('平台交付等待超时；保留原任务 ID，请人工核对，不能盲目重建。');
      await sleep(input.pollMs);
    }
    await activities.phase(id,'verifying','回读资源并获取观测验收证据。');
    const verificationDeadline=Date.now()+input.verificationTimeoutMs;
    while(!await activities.verify(id)){
      if(Date.now()>=verificationDeadline)throw Error('验收证据等待超时；资源已经交付，保留实例供人工核验。');
      await activities.phase(id,'waiting_verification','观测样本缺失；不将 no_data 视为健康。');
      await sleep(input.pollMs);
    }
    await activities.finish(id,'fulfilled');return {status:'fulfilled' as const,jobId};
  }catch(error){
    const cause=error instanceof Error&&error.cause instanceof Error?error.cause:error;
    await activities.finish(id,'failed',cause instanceof Error?cause.message:String(cause));
    // Preserve an actual failed Temporal execution, as well as the business projection.
    throw error;
  }
}
