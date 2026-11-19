import {beforeEach,afterEach,describe,it,expect} from 'vitest';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {MysqlStore} from '../server/temporal/store';
import {freshDevelopment} from './development';
import {parseIntent,runWorkflow} from './engine';
import type {SkillInvocation} from './skill-types';
let directory:string,store:MysqlStore;
beforeEach(()=>{directory=mkdtempSync(join(tmpdir(),'mysql-store-'));store=new MysqlStore(join(directory,'business.sqlite'))});
afterEach(()=>{store.close();rmSync(directory,{recursive:true,force:true})});
function application(name='lab-test'){const state=freshDevelopment();runWorkflow(parseIntent('申请应用 '+name+'，使用 Node.js 模板。'),[],'none',undefined,undefined,state);return state}
function call(id='request-1',app='lab-test',size=20,fault:SkillInvocation['fault']='none'):SkillInvocation {const intent='为 '+app+' 申请 MySQL，存储 '+size+' GiB。';return {id,intent,source:'cli',requestedSkill:'demo-service-request',fault,status:'accepted',steps:[],createdAt:new Date().toISOString(),plan:parseIntent(intent)}}
function approve(id:string){store.phase(id,'waiting_approval','等待审批');store.decide(id,{decision:'approve',actor:'demo-approver',comment:'同意',at:new Date().toISOString()})}
describe('durable MySQL business boundary',()=>{
  it('preserves exact request identity and approvals across database reopen',()=>{
    store.create(call(),application());store.validate('request-1');approve('request-1');store.close();store=new MysqlStore(join(directory,'business.sqlite'));
    expect(store.create(call(),application()).view.approval?.decision).toBe('approve');expect(store.unsent()).toEqual(['request-1']);
    expect(()=>store.create(call('request-1','lab-test',30),application())).toThrow('内容不一致');
    expect(()=>store.decide('request-1',{decision:'deny',actor:'demo-approver',comment:'不同',at:new Date().toISOString()})).toThrow('不能覆盖');
  });
  it('never provisions before explicit approval and never fulfills without complete evidence',()=>{
    store.create(call('request-1','lab-test',20,'no-data'),application());store.validate('request-1');expect(()=>store.submit('request-1',0)).toThrow('批准');expect(store.jobs()).toHaveLength(0);
    approve('request-1');const id=store.submit('request-1',0);expect(store.submit('request-1',0)).toBe(id);expect(store.jobs()).toHaveLength(1);expect(store.readDelivery('request-1')).toBe(true);
    expect(store.verify('request-1')).toBe(false);expect(()=>store.finish('request-1','fulfilled')).toThrow('完整证据');
    store.phase('request-1','waiting_verification','缺证据');store.allowEvidence('request-1');expect(store.verify('request-1')).toBe(true);store.finish('request-1','fulfilled');
    expect(store.read('request-1').view.phase).toBe('fulfilled');expect(store.read('request-1').view.evidence?.synthetic).toBe(true);
  });
  it('checks shared reservations atomically when concurrent approvals consume quota',()=>{
    const baseline=application('lab-one');runWorkflow(parseIntent('申请应用 lab-two，使用 Node.js 模板。'),[],'none',undefined,undefined,baseline);
    store.create(call('one','lab-one',60),baseline);store.create(call('two','lab-two',60),baseline);
    store.validate('one');store.validate('two');approve('one');approve('two');store.submit('one',1000);
    expect(()=>store.submit('two',1000)).toThrow('配额不足');expect(store.jobs()).toHaveLength(1);
  });
  it('keeps one external job across distinct equivalent requests and rejects conflicting specs',()=>{
    const baseline=application();for(const id of ['first','second']){store.create(call(id),baseline);store.validate(id);approve(id);store.submit(id,0)}
    expect(store.jobs()).toHaveLength(1);expect(store.read('first').view.jobId).toBe(store.read('second').view.jobId);
    store.create(call('conflict','lab-test',40),baseline);expect(()=>store.validate('conflict')).toThrow('规格冲突');
  });
  it('does not regress terminal state or invent missing applications',()=>{
    store.create(call(),freshDevelopment());expect(()=>store.validate('request-1')).toThrow('申请应用');store.finish('request-1','failed','应用缺失');store.phase('request-1','waiting_approval','晚到写入');expect(store.read('request-1').view.phase).toBe('failed');
    expect(()=>store.decide('request-1',{decision:'approve',actor:'demo-approver',at:new Date().toISOString(),comment:'晚到'})).toThrow('不处于');
  });
});
