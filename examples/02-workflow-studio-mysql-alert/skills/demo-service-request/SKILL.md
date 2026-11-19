---
name: demo-service-request
description: 通过 Skill 调用 Workflow Studio Demo 的申请应用与 Temporal MySQL 申请、审批、交付和验收流程，支持查询进度和中断后接续。用户要求在 Demo 中申请应用、数据库或演示申请履约时使用；不申请真实云资源。
---

# Demo 服务申请

使用 [invoke.mjs](../workflow-sandbox/scripts/invoke.mjs)，指定 `--skill demo-service-request`。必须实际调用脚本并回读结果，不能仅生成计划或场景 JSON 后报告完成。

项目目录是本 Skill 向上两层。完整启动方式为 `npm ci`、`npm run temporal:install`（首次）和 `npm run demo`。已有服务时先查询状态，不重复启动。`npm run dev` 只启动工作台/API，MySQL 另需 Temporal Server 和 Worker，详见项目 README。不要在引擎不可达时退回同步模拟器或绕过审批。

## 发起请求

将自然表达整理成以下执行句式，保留应用名、规格与范围。无法保留的额外要求应报告缺口。以下路径应换为实际脚本绝对路径：

```bash
node /absolute/path/to/workflow-sandbox/scripts/invoke.mjs --skill demo-service-request --intent '申请应用 lab-order-api，使用 Node.js 模板。'
node /absolute/path/to/workflow-sandbox/scripts/invoke.mjs --skill demo-service-request --intent '为 lab-order-api 申请 MySQL，存储 20 GiB。' --request-id mysql-demo-001
```

应用名为不超过 32 字符的 `lab-` 开头小写字母、数字及连字符；模板 Node.js；环境 sandbox。MySQL 固定 2 核 / 4 GiB，存储为 20—100 GiB、10 的整数倍。MySQL 需要已登记应用；同时要求应用和数据库时，先申请应用。仅要求数据库且应用缺失时，报告前置条件，不自行增加申请范围。

MySQL 发起后返回 `invocation.mysql`，包括 `workflowId`、`runId`（引擎接受后）、`requestId`、`phase` 与审计事件。`accepted` 只代表持久受理；`waiting_approval` 代表等待审批，均不是交付成功。

## 审批、等待与恢复

提供申请规格和调用 ID，等待用户在页面“批准申请 / 拒绝申请”。用户明确要求通过脚本审批时，使用下列命令；对已经授权的同一笔审批不重复索要确认。不要把普通资源申请理解为自动代用户批准；明确要求演示完整审批链路的测试申请可以完成模拟审批。

```bash
node /absolute/path/to/workflow-sandbox/scripts/invoke.mjs --status mysql-demo-001
node /absolute/path/to/workflow-sandbox/scripts/invoke.mjs --approve mysql-demo-001 --comment '批准本次 sandbox 演示申请'
node /absolute/path/to/workflow-sandbox/scripts/invoke.mjs --deny mysql-demo-001 --comment '拒绝原因'
node /absolute/path/to/workflow-sandbox/scripts/invoke.mjs --wait mysql-demo-001 --wait-seconds 60
```

本机审批固定记录为 `demo-approver`，不能声称已验证真实审批人身份或生产授权。已有审批决定不可被相反决定覆盖。审批记录先落盘，Temporal Signal 只负责唤醒；Worker 停止期间也可以记录审批，恢复后继续。

响应丢失时先用 `--status CALL_ID` 查询；重发必须复用原 `--request-id` 和完全相同参数。不要为同一次未知结果生成新 ID。重启同一状态目录、任务队列和 Temporal 数据库后，等待原流程继续，不重新提交资源。MySQL 调用去重记录长期保存在 SQLite，不受最近 50 条旧流程记录限制。

## 验收标准

- 应用：`invocation.status === succeeded` 且 `invocation.run.development.request.status === fulfilled`。
- MySQL：`invocation.status === succeeded`、`invocation.mysql.phase === fulfilled`，且有批准记录、平台回读的 `database` 和 `evidence.complete === true`。
- `waiting_verification` 表示资源可能已经交付，但验收未通过；`no_data` 不能当成健康。演示补样本可用页面按钮或 `--evidence CALL_ID`，只改变合成观测适配器，不补写真实 DataFox 数据。
- `failed / denied / blocked / rejected` 必须报告原因与已发生的业务效果，不声称资源一定未创建；交付后失败保留已有实例与任务供核对。

退出码：0 成功或普通查询成功；2 失败/阻断/拒绝；3 已受理或仍在等待（不是错误，也不是履约完成）；1 参数/连接错误。`--wait` 默认最多等待 60 秒，超时只停止 CLI 等待，不取消工作流。还支持 `--intent-file FILE`、`--list`、`--state`。

完成后返回调用 ID、业务申请 ID、Temporal Workflow/Run ID、数据库 ID 与验收来源，提示在工作台“MySQL 持久申请”查看同一记录。Temporal 是真实引擎；MySQL 与观测适配器均为合成，未连接真实 MySQL 或 DataFox，不生成凭据。
