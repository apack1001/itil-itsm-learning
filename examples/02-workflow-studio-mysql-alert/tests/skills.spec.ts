import {test,expect} from '@playwright/test';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {resolve} from 'node:path';

const exec=promisify(execFile),script=resolve('skills/workflow-sandbox/scripts/invoke.mjs');
test.beforeEach(async({request})=>{expect((await request.post('/api/skills/reset',{data:{}})).ok()).toBe(true)});

test('an actual Skill script changes the live page without submitting the UI form',async({page,baseURL})=>{
  await page.goto('/');await expect(page.getByText('本地 Skill API 已连接',{exact:true})).toBeVisible();
  const first=await exec(process.execPath,[script,'--url',baseURL!,'--skill','demo-service-request','--intent','申请应用 lab-cli-visible，使用 Node.js 模板。']);
  const application=JSON.parse(first.stdout).invocation;
  await expect(page.getByLabel('最近 Skill 调用')).toContainText(application.id);await expect(page.getByLabel('最近 Skill 调用')).toContainText('Skill 脚本（CLI）');
  await expect(page.getByLabel('应用交付结果')).toContainText('lab-cli-visible');await expect(page.getByLabel('申请单结果')).toContainText('已履约');
  const second=await exec(process.execPath,[script,'--url',baseURL!,'--skill','demo-service-request','--intent','为 lab-cli-visible 申请 MySQL，存储 20 GiB。']);
  const mysql=JSON.parse(second.stdout).invocation;
  await expect(page.getByLabel('最近 Skill 调用')).toContainText(mysql.id);await expect(page.getByLabel('MySQL 交付结果')).toContainText('APP-LAB-0001');
  await expect(page.getByLabel('最近 Skill 调用')).toContainText('加载 SKILL.md');await expect(page.getByLabel('最近 Skill 调用')).toContainText(mysql.definitionSha256);
  await page.reload();await expect(page.getByLabel('最近 Skill 调用')).toContainText(mysql.id);await expect(page.getByText('2 条 Request',{exact:true})).toBeVisible();
  const status=JSON.parse((await exec(process.execPath,[script,'--url',baseURL!,'--status',mysql.id])).stdout);expect(status.run.id).toBe(mysql.run.id);
});

test('the page invokes the selected Skill and rejects incompatible workflows',async({page})=>{
  await page.goto('/');await page.getByRole('button',{name:'申请应用',exact:true}).click();
  await page.getByLabel('执行 Skill').selectOption('workflow-sandbox');await page.getByRole('button',{name:'调用 Skill 并执行',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('不支持该 Workflow');await expect(page.getByText('0 个应用',{exact:true})).toBeVisible();
  await page.getByLabel('执行 Skill').selectOption('demo-service-request');await page.getByRole('button',{name:'查看 SKILL.md',exact:true}).click();
  await expect(page.locator('.skill-definition')).toContainText('name: demo-service-request');
  await page.getByRole('button',{name:'调用 Skill 并执行',exact:true}).click();await expect(page.getByLabel('申请单结果')).toContainText('已履约');
  await expect(page.getByLabel('最近 Skill 调用')).toContainText('显式指定 demo-service-request');await expect(page.getByLabel('最近 Skill 调用')).toContainText('工作台入口');
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('Skill evidence and the executable command fit on mobile',async({page,baseURL})=>{
  await page.setViewportSize({width:390,height:844});await page.goto('/');
  await exec(process.execPath,[script,'--url',baseURL!,'--skill','demo-service-request','--intent','申请应用 lab-mobile-skill，使用 Node.js 模板。']);
  await expect(page.getByLabel('应用交付结果')).toContainText('lab-mobile-skill');
  await page.locator('.skill-command summary').click();await expect(page.locator('.skill-command')).toContainText('npm run skill -- --skill demo-service-request');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});
test('a legacy browser snapshot is backed up before adopting existing shared state',async({page})=>{
  await page.goto('/');await expect(page.getByText('本地 Skill API 已连接',{exact:true})).toBeVisible();
  await page.evaluate(()=>localStorage.setItem('workflow-sandbox-public-v1',JSON.stringify({rules:[{id:'legacy-rule',resourceId:'lab-db-01',metric:'cpu',threshold:82,minutes:5}],intent:'旧存档'})));
  await page.reload();await expect(page.getByText('本地 Skill API 已连接',{exact:true})).toBeVisible();
  const preserved=await page.evaluate(()=>JSON.parse(localStorage.getItem('workflow-sandbox-browser-backup-v1')!));
  expect(preserved.rules[0].id).toBe('legacy-rule');expect(preserved.rules[0].threshold).toBe(82);
});
