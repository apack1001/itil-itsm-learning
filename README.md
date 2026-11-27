# ITIL / ITSM 与运维工作流

这是一套通用的学习材料与可执行教学样例。主线是：用共享的运维对象连接独立工作，把领域能力封装成 Action，通过 Spoke 与 Subflow 形成能够回读验收的 Workflow。

教学样例中的资源、指标、规则与执行记录均为合成数据。材料围绕通用设计与合成案例展开，公开案例阅读笔记另行注明来源，并区分来源事实与教学设计。示例不连接数据库、外部模型或远程监控服务。

## 阅读顺序

1. [学习目标](00-training-plan/README.md) → [ITSM 基础](01-learning/01-service-management.md)。
2. [集成与流程分层](02-product-research/01-workflow-and-integration.md) → [Spoke 与 Action](02-product-research/02-spoke-and-action.md) → [Subflow 编排](02-product-research/03-subflow-and-execution.md)。
3. [意图到 Workflow](02-product-research/04-intent-to-workflow.md) → [监控告警参考模式](03-reference-patterns/01-monitoring-and-alerting.md)。
4. [运维本体](04-operational-design-and-roadmap/01-operational-ontology.md) → [状态机](04-operational-design-and-roadmap/02-state-machines.md) → [效果衡量](04-operational-design-and-roadmap/03-capability-metrics.md)。
5. [教学讲稿](workflow-practice-speech.md) → [交互 Demo](examples/README.md) → [验收方法](05-training-and-validation/01-acceptance.md)。

[文档地图](document-catalog.md)列出全部主题，[阅读版](workflow-practice-speech.html)可在浏览器本地打开。

新增阅读：[从告警响应到共同服务模型](03-reference-patterns/02-alert-response-and-service-model.md)。结合公开案例，学习告警、Incident、Problem 的职责边界，以及 CSDM 关系如何参与实际响应；附原创示意图与[来源资料](03-reference-patterns/resources/alert-response-reading-list.md)。

## 启动交互 Demo

使用 Node.js 22.12 或以上版本，在本目录执行：

```bash
cd examples/02-workflow-studio-mysql-alert
npm ci
npm run dev
```

打开 http://127.0.0.1:4608/。点击“CPU 告警”，再点击“调用 Skill 并执行”，观察对象定位、指标校验、配置对账、条件写入和回读。点击 Spoke、Action 或 Subflow 可查看契约与本次执行证据。

新增两个系统级 Spoke：**ITSM 管理系统**管理 Incident、Problem、Change 与知识条目；**资源运维系统**统一检查计算、存储、网络资源。依次体验“资源联合诊断 → Incident 分派 → Problem 关联 → Change 草案”，查看资源证据如何进入工单与变更计划。Change 保留待审批草案状态，不实际修改资源。

研发交付路径新增 **研发平台** 与 **CI/CD 工具包**：依次执行“申请应用 → 申请 MySQL → 构建应用 → 发布应用”。申请单回读验收后履约，构建通过门禁后生成制品，发布健康检查通过后切换测试环境版本。再构建并发布 v2，可体验回滚。各系统关系、失败尝试和当前版本保存在研发交付台账中，全部为本地模拟。

现在也可从 Skill 实际触发流程：在 Demo 目录执行 `npm run skill -- --skill demo-service-request --intent '申请应用 lab-order-api，使用 Node.js 模板。'`。页面会自动显示来自 Skill 脚本的调用记录和交付结果。入口见 [服务申请 Skill](examples/02-workflow-studio-mysql-alert/skills/demo-service-request/SKILL.md)，完整链路见 [Demo 说明](examples/02-workflow-studio-mysql-alert/README.md)。

全部模拟在本机 Skill API 执行；无需服务凭据。规划采用离线语句解析，不代表实时模型生成。页面、Skill 脚本共用 `.runtime/skill-state.json` 中的规则、工单和交付对象，支持刷新与服务重启恢复；“重置演示”清除共享沙盒的新增对象并恢复两条合成历史 Incident。

命令行入口：`python3 examples/01-alert-workflow/demo.py`。

## 维护

文档中的状态与契约是教学参考设计，不作为某个软件版本的默认行为。业务完成、配置保存、信号恢复和通知送达分别验收。所有演示结果只代表合成样例，不推导真实业务覆盖率或生产准确率。

运行 `python3 scripts/validate_materials.py` 检查本地引用、文件类型和演示契约。生成阅读页：`python3 scripts/build_reading.py`。文档检查见 [validation.json](05-training-and-validation/validation.json)，功能与内容检查汇总见 [交付验证](05-training-and-validation/delivery-validation.json)。
