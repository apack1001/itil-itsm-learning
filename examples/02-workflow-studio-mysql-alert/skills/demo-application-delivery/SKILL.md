---
name: demo-application-delivery
description: 通过 Skill 调用 Workflow Studio Demo 的应用构建、制品交付、测试环境发布和回滚流程。用户要求演示 Demo 的 CI/CD 或运行已有演示应用的构建发布时使用；不执行真实代码构建或云部署。
---

# Demo 构建发布

使用 [invoke.mjs](../workflow-sandbox/scripts/invoke.mjs)，指定 `--skill demo-application-delivery`。项目目录是本 Skill 向上两层；服务未启动时运行 `npm run dev`，缺依赖才运行 `npm ci`。

用实际脚本路径调用：

将用户自然表达整理成下列执行句式，保留应用、版本和操作范围；离线入口不处理对话包装或额外未支持的要求。

```bash
node /absolute/path/to/workflow-sandbox/scripts/invoke.mjs --skill demo-application-delivery --intent '构建应用 lab-order-api 的 v1。'
node /absolute/path/to/workflow-sandbox/scripts/invoke.mjs --skill demo-application-delivery --intent '发布应用 lab-order-api 的 v1 到测试环境。'
node /absolute/path/to/workflow-sandbox/scripts/invoke.mjs --skill demo-application-delivery --intent '回滚应用 lab-order-api 到上一版本。'
```

保留用户指定的应用、版本与任务范围。版本支持 v1/v2；已有应用工作空间是前置条件；发布需要目标版本的成功制品；回滚需要上一成功版本。只要求构建时不自动发布；只要求发布时不使用其他版本替代缺失制品。用户明确要求构建并发布时顺序调用，前一步失败后停止后续动作。

检查 `invocation.status`、`invocation.run.development` 和 `invocation.error`，报告调用 ID、构建／制品／发布 ID、版本及回读状态。CI 失败不生成制品，CD 健康检查失败保留当前运行版本；重复成功构建与等价发布复用，重复回滚不来回切换。

脚本支持 `--intent-file FILE`；响应丢失先用 `--status CALL_ID` 回查，重发复用 `--request-id CALL_ID`。工作台可看到来源为“Skill 脚本”的同一记录。结果均为本地模拟，不代表真实 Git、测试、镜像仓库或生产操作。
