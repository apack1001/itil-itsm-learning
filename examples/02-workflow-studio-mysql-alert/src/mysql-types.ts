import type {MysqlRequestSpec, Application, MysqlInstance} from './development';
export type MysqlPhase = 'queued'|'validating'|'waiting_approval'|'provisioning'|'waiting_delivery'|'verifying'|'waiting_verification'|'fulfilled'|'denied'|'failed';
export type MysqlFault = 'none'|'quota-exceeded'|'timeout'|'no-data';
export interface ApprovalDecision {decision:'approve'|'deny';actor:'demo-approver';comment:string;at:string}
export interface MysqlEvidence {source:'demo-observability';synthetic:true;entityId:string;observedAt:string;window:{from:string;to:string};complete:boolean;reason?:string;checks:{name:string;passed:boolean}[]}
export interface MysqlEvent {key:string;at:string;detail:string}
export interface MysqlExecution {
  engine:'temporal';workflowId:string;runId?:string;requestId:string;phase:MysqlPhase;spec:MysqlRequestSpec;
  application?:Application;approval?:ApprovalDecision;jobId?:string;database?:MysqlInstance;evidence?:MysqlEvidence;
  events:MysqlEvent[];error?:string;transportError?:string;updatedAt:string;
}
export interface MysqlWorkflowInput {invocationId:string;approvalTimeoutMs:number;deliveryTimeoutMs:number;verificationTimeoutMs:number;pollMs:number}
export const MYSQL_PHASE_LABELS:Record<MysqlPhase,string>={queued:'已受理，等待调度',validating:'校验申请',waiting_approval:'等待审批',provisioning:'提交交付',waiting_delivery:'等待平台交付',verifying:'交付回读与验收',waiting_verification:'等待验收证据',fulfilled:'已履约',denied:'审批拒绝',failed:'流程失败'};
export const MYSQL_TERMINAL:MysqlPhase[]=['fulfilled','denied','failed'];
