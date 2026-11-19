import {test,expect,type Page} from '@playwright/test';
test.beforeEach(async({request})=>{const response=await request.post('/api/skills/reset',{data:{}});expect(response.ok()).toBe(true)});

async function execute(page:Page,name:string,condition='none'){
  await page.getByRole('button',{name,exact:true}).click();
  await page.getByLabel('演示条件').selectOption(condition);
  await page.getByRole('button',{name:'调用 Skill 并执行',exact:true}).click();
}

test('developer request to CI/CD and rollback is linked, repeatable and persistent',async({page})=>{
  const errors:string[]=[],external:string[]=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(!/^(127\.0\.0\.1|localhost)$/.test(new URL(r.url()).hostname)&&!r.url().startsWith('data:'))external.push(r.url())});
  await page.goto('/');
  await page.getByRole('button',{name:'打开 研发平台 Spoke',exact:true}).click();
  for(const name of ['应用','模板','代码仓库','环境'])await expect(page.getByRole('complementary').getByRole('heading',{name,exact:true})).toBeVisible();
  await page.getByRole('button',{name:'打开 CI/CD 工具包 Spoke',exact:true}).click();
  await page.getByRole('button',{name:'查看动作 回读版本制品',exact:true}).click();await page.getByRole('button',{name:'试运行只读 Action',exact:true}).click();
  await expect(page.getByRole('complementary')).toContainText('ART-LAB-0001');await expect(page.getByText('0 个应用',{exact:true})).toBeVisible();
  await execute(page,'申请应用');await expect(page.getByLabel('申请单结果')).toContainText('已履约');
  await expect(page.getByLabel('应用交付结果')).toContainText('PIPE-LAB-0001');await expect(page.getByLabel('应用交付结果')).toContainText('git.example/lab/lab-order-api');
  await page.getByRole('button',{name:'调用 Skill 并执行',exact:true}).click();await expect(page.getByRole('heading',{name:'应用工作空间已复用，申请验收通过',exact:true})).toBeVisible();
  await execute(page,'申请 MySQL');await expect(page.getByLabel('MySQL 交付结果')).toContainText('20 GiB 存储');await expect(page.getByLabel('MySQL 交付结果')).toContainText('APP-LAB-0001');
  await page.reload();await expect(page.getByLabel('MySQL 交付结果')).toBeVisible();await expect(page.getByText('2 条 Request',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'调用 Skill 并执行',exact:true}).click();await expect(page.getByRole('heading',{name:'MySQL 已复用，申请验收通过',exact:true})).toBeVisible();
  await execute(page,'构建应用');await expect(page.getByLabel('CI 构建结果')).toContainText('构建通过');await expect(page.getByLabel('构建制品结果')).toContainText('BUILD-LAB-0001');
  await execute(page,'发布应用');await expect(page.getByLabel('CD 发布结果')).toContainText('发布成功');
  await execute(page,'构建 v2');await expect(page.getByLabel('构建制品结果')).toContainText('v2');
  await execute(page,'发布 v2');await expect(page.getByLabel('CD 发布结果')).toContainText('v2');
  await execute(page,'回滚应用');await expect(page.getByLabel('CD 发布结果')).toContainText('回滚成功');await expect(page.getByLabel('CD 发布结果')).toContainText('v1');
  await page.reload();await expect(page.getByLabel('CD 发布结果')).toContainText('回滚成功');
  await page.getByRole('button',{name:'调用 Skill 并执行',exact:true}).click();await expect(page.getByRole('heading',{name:'回滚结果已复用，未重复切换',exact:true})).toBeVisible();
  await page.locator('.development-ledger summary').click();await expect(page.getByRole('table')).toContainText('v1 · 已回滚');await expect(page.getByRole('table')).toContainText('20 GiB · ready');
  await page.getByRole('button',{name:'重置演示',exact:true}).click();for(const text of ['0 条 Request','0 个应用','0 个 MySQL'])await expect(page.getByText(text,{exact:true})).toBeVisible();
  expect(errors).toEqual([]);expect(external).toEqual([]);
});

test('quota, CI and health checks block delivery at their actual boundaries',async({page})=>{
  await page.goto('/');await execute(page,'申请 MySQL');await expect(page.getByRole('alert')).toContainText('请先运行“申请应用”');
  await execute(page,'申请应用');await expect(page.getByLabel('申请单结果')).toContainText('已履约');
  await execute(page,'申请 MySQL','quota-exceeded');await expect(page.getByRole('alert')).toContainText('配额不足');await expect(page.getByText('0 个 MySQL',{exact:true})).toBeVisible();await expect(page.getByText('1 条 Request',{exact:true})).toBeVisible();
  await execute(page,'构建应用','build-failed');await expect(page.getByLabel('CI 构建结果')).toContainText('构建失败');await expect(page.getByRole('alert')).toContainText('未生成制品');
  await execute(page,'发布应用');await expect(page.getByRole('alert')).toContainText('尚无合格制品');
  await execute(page,'构建应用');await expect(page.getByLabel('构建制品结果')).toBeVisible();
  await execute(page,'发布应用');await expect(page.getByLabel('CD 发布结果')).toContainText('发布成功');
  await execute(page,'构建 v2');await expect(page.getByLabel('构建制品结果')).toContainText('v2');
  await execute(page,'发布 v2','deploy-failed');await expect(page.getByRole('alert')).toContainText('运行版本保持不变');await expect(page.getByLabel('CD 发布结果')).toContainText('健康检查失败');
  await page.locator('.development-ledger summary').click();await expect(page.getByRole('table')).toContainText('v1 · 运行中');
  await page.reload();await expect(page.getByLabel('CD 发布结果')).toContainText('健康检查失败');
  await page.getByRole('button',{name:'调用 Skill 并执行',exact:true}).click();await expect(page.getByLabel('CD 发布结果')).toContainText('发布成功');
  await page.locator('.development-ledger summary').click();await expect(page.getByRole('table')).toContainText('v2 · 运行中');
});

test('application and MySQL workflows are usable from collection on a narrow viewport',async({page})=>{
  await page.setViewportSize({width:390,height:844});await page.goto('/');
  await page.getByRole('button',{name:'Workflow 集合',exact:true}).click();
  await page.getByRole('article').filter({has:page.getByRole('heading',{name:'申请应用',exact:true})}).getByRole('button',{name:'使用此流程'}).click();
  await page.getByRole('button',{name:'调用 Skill 并执行',exact:true}).click();await expect(page.getByLabel('应用交付结果')).toBeVisible();
  await execute(page,'申请 MySQL');await expect(page.getByLabel('MySQL 交付结果')).toBeVisible();
  await page.getByRole('button',{name:'查看子流程 申请履约验收',exact:true}).click();await expect(page.getByRole('complementary').getByRole('heading',{name:'申请履约验收',exact:true})).toBeVisible();
  await page.locator('.development-ledger summary').click();await expect(page.getByRole('table')).toContainText('lab-order-api');
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test('older browser state keeps existing alert and ITSM records when developer storage is absent',async({page})=>{
  await page.goto('/');await execute(page,'CPU 告警');await expect(page.getByText('1 条模拟规则',{exact:true})).toBeVisible();
  await execute(page,'Incident 分派');await expect(page.getByText('1 条开放 Incident',{exact:true})).toBeVisible();
  await page.evaluate(()=>{const key='workflow-sandbox-public-v1';const value=JSON.parse(localStorage.getItem(key)!);delete value.development;localStorage.setItem(key,JSON.stringify(value))});
  await page.reload();await expect(page.getByText('1 条模拟规则',{exact:true})).toBeVisible();await expect(page.getByText('1 条开放 Incident',{exact:true})).toBeVisible();
  await execute(page,'申请应用');await expect(page.getByText('1 个应用',{exact:true})).toBeVisible();await expect(page.getByText('1 条模拟规则',{exact:true})).toBeVisible();
});
