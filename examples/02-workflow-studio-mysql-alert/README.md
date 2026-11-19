# Demo 02：Workflow Studio

一个完全本地的教学工作台：3 个可执行 Skill、七个 Spoke、57 个 Action、24 个 Subflow、12 类 Workflow。覆盖应用与 MySQL 申请、CI/CD 交付、告警配置，以及 Incident、Problem、Change 协作。

## 启动

需要 Node.js 22.13 或以上版本（推荐 Node.js 24 LTS）、curl 和 tar。Temporal SDK 已写入 lockfile，CLI 固定为 v1.10.1 并校验官方 SHA-256。

```bash
npm ci
npm run temporal:install
npm run demo
```

打开 http://127.0.0.1:4608/；Temporal UI 为 http://127.0.0.1:8233/。`npm run demo` 同时启动持久化 Temporal 开发服务器、独立 Worker 和工作台/API。`npm run dev` 只启动工作台/API，不会自动启动引擎或 Worker。业务流程由本机 Skill API 执行，页面与 Skill 脚本共用状态。`npm run build` 后用 `npm run preview` 可预览同样的链路；只托管静态文件时需要另配本地 Skill API，页面不会绕过 Skill 直接执行。

## 通过 Skill 实际触发业务流程

| Skill | 文件 | 可调用的业务流程 |
|---|---|---|
| `demo-service-request` | [SKILL.md](skills/demo-service-request/SKILL.md) | 申请应用、申请 MySQL |
| `demo-application-delivery` | [SKILL.md](skills/demo-application-delivery/SKILL.md) | 构建、发布、回滚 |
| `workflow-sandbox` | [SKILL.md](skills/workflow-sandbox/SKILL.md) | 告警、观测、资源诊断、Incident、Problem、Change 草案 |

Agent 读取对应 Skill，将用户目标整理为受支持的执行参数，再调用共享的 [invoke.mjs](skills/workflow-sandbox/scripts/invoke.mjs)。在当前 Demo 目录可以直接验证：

```bash
npm run skill -- --skill demo-service-request --intent '申请应用 lab-order-api，使用 Node.js 模板。'
npm run skill -- --skill demo-service-request --intent '为 lab-order-api 申请 MySQL，存储 20 GiB。'
npm run skill -- --skill demo-application-delivery --intent '构建应用 lab-order-api 的 v1。'
```

应用和原有流程返回 `invocation.run`；MySQL 异步返回 `invocation.mysql`，包含业务申请、Temporal Workflow / Run ID、进度与结果。受理不代表履约。页面无需点击执行按钮，也会自动出现相同的调用、申请单和交付结果。页面“Skill 调用入口”展示调用来源、Skill 文件指纹、Workflow 及六阶段调用证据；可查看实际加载的 SKILL.md。

脚本还支持 `--list`、`--status CALL_ID`、`--intent-file FILE`、`--request-id CALL_ID`。命令需不带 npm 的前置输出时，直接运行 `node skills/workflow-sandbox/scripts/invoke.mjs ...`。调用成功退出 0，业务失败或拒绝退出 2，异步受理或等待退出 3，连接／参数错误退出 1。响应未知时先按调用 ID 回查，重发复用同一 ID；原有同步流程保留最近 50 次调用；MySQL 去重记录单独持久化，不受该上限影响。

实际路径为 **Agent → Skill 脚本 → `/api/skills/invoke` → 加载已注册 Skill → 校验 Workflow 范围 → MySQL 的 Temporal 工作流（其余流程仍为原执行器） → Action 适配器 → 持久化与回读**。工作台按钮也调用同一 API；自动匹配采用离线规则，不运行大模型，也不把 Markdown 当可执行代码。`npm run scenario` 继续只生成计划。

共享状态保存于 `.runtime/skill-state.json`，本机服务重启后可恢复。空服务首次连接时可导入当前浏览器旧存档；覆盖浏览器缓存前会在 `workflow-sandbox-browser-backup-v1` 保留旧存档。如果服务器已存在调用，则以共享状态为准，不覆盖服务器对象。存在持久化 MySQL 申请后，“重置演示”会拒绝删除恢复依据；新一轮演示应使用独立状态目录和任务队列。并发调用在单进程内排队，文件原子写入；不是分布式事务系统。

## 体验顺序

1. 点击“CPU 告警”，再点击“调用 Skill 并执行”：首次创建并回读。
2. 再次执行相同意图：复用已有规则，规则数量不变。
3. 点击“内存＋面板”：复用子流程，附加面板结果。
4. 点击 Spoke 查看 Action；点击 Action 查看字段并试运行只读动作；点击 Subflow 查看本次节点输入输出。
5. 选择无数据、超时回查或配置冲突，检查异常终点与规则数量。
6. 刷新或重启服务可恢复共享合成状态；没有 Temporal MySQL 申请时，“重置演示”清空同步记录并恢复两条合成历史事件。

## ITSM 与资源运维 Spoke

一个 Spoke 对应一个系统的能力包；Incident、Problem、计算、存储等作为包内动作分组。

| 系统 | 分组与能力 | 负责的对象 |
|---|---|---|
| ITSM 管理系统 | Incident、Problem、Change、Knowledge；Request 目录准入、登记、履约与回读 | 事件、问题、变更草案、知识条目与服务申请 |
| 资源运维系统 | 依赖拓扑、计算／存储／网络诊断；MySQL 配额检查、交付与回读 | 资源状态、运维计划与合成 MySQL 实例 |

原有资源目录负责稳定身份，监控系统负责指标，告警系统负责规则。两个新系统通过 `resourceId` 关联：`lab-db-01` → `lab-vm-01` / `lab-vol-01` / `lab-net-01`。原有 Action 目录试运行仍是 `local-memory`；新的 MySQL Temporal 适配器使用本地 SQLite 持久记录，不调用真实 ITSM 或资源平台。

依次点击以下示例并“调用 Skill 并执行”：

1. **资源联合诊断**：只读展示计算、存储、网络证据和处置建议。
2. **Incident 分派**：依据异常证据登记事件并分派至计算运维组；重复运行复用同一开放事件。状态保持“处理中”，不会宣称服务已恢复。
3. **Problem 关联**：将同资源、同症状的历史与当前事件关联至一个 Problem。内置两条已恢复的历史 Incident，便于直接演示重复事件；新增关联可合并，根因保持待确认。
4. **Change 草案**：为已有 Problem 登记包含实施、回退、验收方案的变更草案；重复执行复用。未先关联 Problem 时明确停止。状态保持 `draft / pending`，不自动审批或实施扩容。

将示例资源换为 `lab-db-02` 可查看健康资源路径：诊断成功，但无异常证据时不创建 Incident，无重复事件时不创建 Problem。原告警异常注入只适用于“配置告警”。

刷新后保存当前规则、ITSM 工单、研发交付台账与执行轨迹。未创建 Temporal MySQL 申请时，“重置演示”可恢复两条合成历史 Incident。只读 Action 的独立试运行不改变工作台状态。

新增示例语句：

> 查看 lab-db-01 的计算、存储和网络资源。

> 登记 lab-db-01 的 Incident 并分派。

> 关联 lab-db-01 的 Problem。

> 规划 lab-db-01 的 Change 草案。

## 研发平台与 CI/CD 工具包

| 系统 | 包内分组 | 对象与能力 |
|---|---|---|
| 研发平台 | 应用、模板、代码仓库、环境 | 从 Node.js 服务模板登记应用归属，初始化合成仓库与测试环境，回读工作空间 |
| CI/CD 工具包 | 流水线、源码版本、CI 构建、制品、CD 发布 | 锁定 commit，模拟检出／测试／打包，登记制品，发布、健康检查、回滚与运行版本回读 |

应用申请与资源申请复用 ITSM 的 Request 契约；MySQL 由资源运维系统交付；应用、仓库、环境由研发平台交付；构建、制品和版本由 CI/CD 管理。

体验完整研发交付路径，每一步点击对应示例后“调用 Skill 并执行”：

1. **申请应用**：标准测试环境目录准入 → 申请单 → 应用 → 仓库 → 环境 → 流水线 → 工作空间回读 → 申请履约完成。
2. **申请 MySQL**：Skill 受理 → Temporal 校验 → 显式人工审批 → 幂等提交交付任务 → 持久等待 → 平台回读 → 合成观测验收 → 申请履约。审批在“MySQL 持久申请”中完成。固定 2 核 / 4 GiB；存储支持 20—100 GiB、10 的整数倍。团队合成配额为 2 个实例、总存储 100 GiB。
3. **构建应用**：锁定 v1 的合成 commit，模拟检出、测试与打包；门禁通过才登记制品。相同成功构建与制品可复用。
4. **发布应用**：只选择 v1 对应的合格制品，模拟发布到测试环境，健康检查通过才切换当前版本。
5. **构建 v2 → 发布 v2 → 回滚应用**：回滚到上一成功制品；重复执行同一回滚不会来回切换版本。

新的 MySQL 申请与实例在“MySQL 持久申请”中展示。原“研发交付台账”保留旧同步记录、最近构建和当前运行版本。申请单只有在交付对象独立回读成功后才进入 `fulfilled`。仓库、数据库、镜像地址都使用 `.example`，无实际网络调用或凭据。

新增语句：

> 申请应用 lab-order-api，使用 Node.js 模板。

> 为 lab-order-api 申请 MySQL，存储 20 GiB。

> 构建应用 lab-order-api 的 v1。

> 发布应用 lab-order-api 的 v1 到测试环境。

> 回滚应用 lab-order-api 到上一版本。

应用名支持不超过 32 字符的 `lab-` 开头小写字母、数字与连字符名称。构建和发布版本支持 v1、v2。MySQL、构建、发布都要求应用工作空间已交付；发布要求目标版本有成功制品，回滚要求存在上一成功版本。

**异常演示**：先选示例，再选演示条件。MySQL 申请可选“配额不足”“写入响应丢失”（交付写入后丢失 Activity 响应）和“无数据”（交付后待验收），构建可选“CI 测试失败”，发布可选“发布健康检查失败”。配额不足会保留失败申请，但不提交交付任务；CI 失败会保留失败构建但不生成制品；发布失败保留失败尝试和原运行版本。切回“正常路径”可重试。已成功且等价的构建、运行版本直接复用，不重新注入故障；可选 v2 演示新版本失败。

本地标准目录自动准入只用于教学，和 ITSM 的 Change 草案审批状态相互独立。Demo 不执行真实 Git 初始化、编译测试、镜像推送、数据库开通或云部署，也不覆盖生产审批与应用退役。

## 告警示例语句

支持的示例意图：

> 为 lab-db-01 配置 CPU 超过 80% 持续 5 分钟的告警。

> 为 lab-db-01 配置内存超过 85% 持续 5 分钟的告警，并返回面板。

> 只检查 lab-db-01 的 CPU 告警。

当前规划器采用离线解析，支持范围由 `src/engine.ts` 与 `src/development.ts` 定义。未知资源、删除、批量和通知交付要求会明确停止。告警与资源诊断仍使用固定资源 `lab-db-01`、`lab-db-02`；新申请的 MySQL 独立记录在持久流程中；观测适配器只返回标明 synthetic 的示例验收数据，没有接入真实监控。每个既有指标样本由固定公式生成。

## 结构

- `src/catalog.ts`：Spoke、Action 和 Subflow 契约。
- `skills/registry.json`：Skill 与允许调用的 Workflow 注册关系。
- `skills/*/SKILL.md`：Agent 可读取的任务操作指引；`skills/workflow-sandbox/scripts/invoke.mjs` 为实际调用脚本。
- `server/skill-service.ts`：Skill 加载、范围校验、调度、去重和共享状态持久化。
- `server/skill-api.ts`：开发／预览服务中的本机 Skill API。
- `src/SkillPanel.tsx`：Skill 入口、定义、调用链与历史展示。
- `src/engine.ts`：意图解析、图校验、内存适配器、对账与执行。
- `src/operations.ts`：资源诊断、ITSM 对象状态、幂等关联与回读执行。
- `src/development.ts`：申请履约、应用工作空间、MySQL 配额、构建制品、发布回滚与持久化校验。
- `src/App.tsx`：工作台、关系图、契约详情与执行轨迹。
- `src/OperationsResult.tsx`：资源证据、关联工单与处置方案展示。
- `src/DevelopmentResult.tsx`：研发交付台账、申请、构建阶段、制品与运行版本展示。
- `materials/fixtures.json`：合成资源与指标。
- `materials/infrastructure.json`：合成计算、存储、网络拓扑及知识条目；历史 Incident 由 `freshOperations()` 初始化。
- `materials/development.json`：教学研发身份、应用模板、准入策略、MySQL 配额与 v1/v2 合成版本。
- `materials/scenario.json`：通过同一规划器生成的示例计划。
- [运维 Skill](skills/workflow-sandbox/SKILL.md)：让 Agent 使用脚本调用实际 Demo 业务流程，并回读执行结果。

运行 `npm run scenario -- --intent "为 lab-db-01 配置 CPU 超过 80% 持续 5 分钟的告警。"` 可生成场景物料。

## 验证

```bash
npm test
npm run build
npm run test:ui
npm run test:temporal
```

模拟只验证配置语义、工单关联与本地流程；未实现实时模型、远程适配、多用户身份授权、持续指标求值、通知送达、真实资源变更、Incident 恢复关闭、Problem 根因确认、Change 审批实施、递归图或通用工作流编辑器。MySQL 使用真实 Temporal 队列与执行历史支持进程中断恢复；业务适配器的 SQLite 文件仍限同机共享，不是生产高可用部署。


## Temporal MySQL 操作与恢复

```bash
npm run skill -- --skill demo-service-request --intent '申请应用 lab-order-api，使用 Node.js 模板。'
npm run skill -- --skill demo-service-request --intent '为 lab-order-api 申请 MySQL，存储 20 GiB。' --request-id mysql-demo-001
npm run skill -- --status mysql-demo-001
# 等待 waiting_approval 后，明确批准（也可以在页面点击）
npm run skill -- --approve mysql-demo-001 --comment '批准 sandbox 演示'
npm run skill -- --wait mysql-demo-001 --wait-seconds 60
```

`--status`、`--wait` 在尚未完成时退出 3；工作流不会因 CLI 退出而取消。审批拒绝用 `--deny ID --comment TEXT`。无数据场景在页面点击“补充模拟观测数据”，或运行 `--evidence ID`；只有资源回读与证据完整后才会变为 `fulfilled`。

需要单独中断 Worker 时，在三个终端分开运行：

```bash
npm run temporal:server
npm run temporal:worker
npm run dev
```

在等待审批或等待交付时停止 Worker，再执行同一条 Worker 命令。API 仍可查询已有进度、记录审批。重新启动相同数据库的 Temporal Server 和相同配置的 API 后，流程保留原 Workflow ID / Run ID；未知启动结果通过稳定 Workflow ID 和 `REJECT_DUPLICATE` 恢复。不要删除 `.runtime` 后期待恢复。

| 数据 | 默认位置 | 作用 |
|---|---|---|
| Temporal 历史 / 队列 / 定时器 | `.runtime/temporal-server.db` | 开发服务器真实持久执行；`start-dev` 不是生产 HA 部署 |
| MySQL 业务记录 | `.runtime/temporal-mysql.sqlite`（含 WAL） | 启动待办、审批与通知待办、任务、实例、验收与审计；事务内重查配额 |
| 其他 Demo 对象 | `.runtime/skill-state.json` | 应用、ITSM、告警、CI/CD 的原存档 |

环境变量：`TEMPORAL_ADDRESS`（默认 127.0.0.1:7233）、`TEMPORAL_NAMESPACE`、`DEMO_TASK_QUEUE`、`DEMO_STATE_FILE`、`DEMO_MYSQL_DB`；API 与 Worker 必须使用相同值；默认队列名包含状态文件路径摘要，隔离不同演示目录。服务器脚本支持 `DEMO_TEMPORAL_DB`、`TEMPORAL_PORT`、`TEMPORAL_UI_PORT`。`npm run demo` 会拒绝占用端口，避免误连已有实例。

默认审批超时 24 小时、交付超时 10 分钟、验收超时 5 分钟，交付延迟 15 秒。可用 `DEMO_APPROVAL_TIMEOUT_MS`、`DEMO_DELIVERY_TIMEOUT_MS`、`DEMO_VERIFICATION_TIMEOUT_MS`、`DEMO_DELIVERY_DELAY_MS`、`DEMO_POLL_MS` 设置演示时间。部署中的 v1 Workflow 变更应考虑历史重放兼容；本期未实现 Worker Versioning 的生产发布管理。

### 实现位置

- `server/temporal/workflows.ts`：确定性 `mysqlRequestV1`、Signal、持久定时器与步骤编排。
- `server/temporal/activities.ts`：可重试外部动作边界；业务校验错误不重试。
- `server/temporal/store.ts`：SQLite 业务事务、幂等、审批与验收证据；大体量真实遥测尚未接入。
- `server/temporal/runtime.ts`：稳定运行 ID、启动待办与审批通知接续、状态投影。
- `src/TemporalMysqlPanel.tsx`：申请选择、审批、交付与验收、审计时间线。
- `scripts/test-temporal.ts`：启动隔离的真实 Server/API/Worker，强制中断并恢复，回读 Temporal 历史并进行浏览器验证；结果保存在 `.runtime/temporal-validation-*/report.json`。

`npm run test:ui` 保留原同步引擎的回归套件（显式 `DEMO_LEGACY_MYSQL=1`）；新默认 Temporal 路径必须运行 `npm run test:temporal`。兼容模式仅用于旧回归，不是引擎故障时的自动回退。

本期验收适配器名为 `demo-observability`，证据明确 `synthetic: true`。DataFox 真正接入、真实 MySQL 开通、多人身份认证和生产审批属于后续工作。本机审批身份固定为 `demo-approver`；API 仍只监听本机并检查同源，不对外发布。
