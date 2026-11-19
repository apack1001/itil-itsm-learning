---
name: workflow-sandbox
description: 在 Workflow Studio Demo 中执行告警配置、指标查询、资源诊断和 Incident、Problem、Change 草案流程。用户要求在 Demo 中运行这些运维任务时使用；应用与 MySQL 申请用 demo-service-request，构建发布用 demo-application-delivery。不操作真实系统。
---

# 调用 Demo 运维流程

可执行入口：[scripts/invoke.mjs](scripts/invoke.mjs)。脚本调用 Demo 的本地 Skill API，与页面共用状态；页面会显示来源为“Skill 脚本”的调用记录。

1. 按项目 [README](../../README.md) 提取目标、资源与参数，不静默替换未支持的要求。
2. Demo 尚未启动时，在本 Skill 向上两层的项目目录运行 `npm run dev`；缺依赖才运行 `npm ci`。默认地址 `http://127.0.0.1:4608/`。
3. 用实际脚本路径调用：

   ```bash
   node /absolute/path/to/workflow-sandbox/scripts/invoke.mjs --skill workflow-sandbox --intent '为 lab-db-01 配置 CPU 超过 80% 持续 5 分钟的告警。'
   ```

4. 检查 `invocation.status`、`invocation.run` 与 `invocation.error`。返回调用 ID、Workflow、业务结果和对象 ID；遇到 `blocked` 或 `rejected`，报告实际缺口。

也支持“查看 lab-db-01 的计算、存储和网络资源。”“登记 lab-db-01 的 Incident 并分派。”“关联 lab-db-01 的 Problem。”“规划 lab-db-01 的 Change 草案。”Change 需要已有 Problem，保持待审批。

脚本支持 `--list`、`--status CALL_ID`、`--intent-file FILE`。复杂文本优先从 UTF-8 文件读取，避免 shell 解释请求中的字符。响应丢失时先按脚本输出的调用 ID 回查；需重发则复用 `--request-id CALL_ID`。去重范围为本地保留的最近 50 次调用。

该 Skill 真实调用本地 Demo 模拟业务引擎。SKILL.md 指导 Agent 调用脚本；API 按注册表限制可调用的 Workflow，并记录 Skill 文件指纹。它不包含大模型推理，不连接真实数据库或云平台。`npm run scenario` 仍只生成计划，不能作为已执行的证据。
