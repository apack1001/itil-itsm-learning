import type {Plan,Rule,Run,Fault} from './engine';
import type {OperationsState} from './operations';
import type {DevelopmentState} from './development';
import type {MysqlExecution} from './mysql-types';

export interface SkillDefinition {id:string;name:string;version:string;description:string;definition:string;workflows:string[];entrypoint:string}
export interface SkillStep {stage:'request'|'match'|'load'|'plan'|'validate'|'execute';status:'succeeded'|'blocked'|'running';detail:string}
export interface SkillInvocation {
  id:string;createdAt:string;source:'workbench'|'cli';intent:string;requestedSkill:string;fault:Fault;
  status:'succeeded'|'blocked'|'rejected'|'accepted'|'running'|'waiting_approval'|'waiting_delivery'|'waiting_verification'|'failed'|'denied';skill?:SkillDefinition;definitionSha256?:string;
  mysql?:MysqlExecution;
  plan?:Plan;run?:Run;error?:string;steps:SkillStep[];
}
export interface SandboxState {
  version:2;revision:number;rules:Rule[];operations:OperationsState;development:DevelopmentState;
  run?:Run;intent?:string;invocations:SkillInvocation[];temporalEnabled?:boolean;
}
export interface InvokeRequest {intent:string;skillId?:string;source?:'workbench'|'cli';fault?:Fault;requestId?:string}
