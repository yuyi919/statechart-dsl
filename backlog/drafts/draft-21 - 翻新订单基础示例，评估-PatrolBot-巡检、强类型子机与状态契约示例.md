---
id: DRAFT-21
title: 翻新订单基础示例，评估 PatrolBot 巡检、强类型子机与状态契约示例
status: Draft
assignee: []
created_date: '2026-12-26T07:09:41Z'
updated_date: '2026-12-26T07:58:09Z'
labels:
  - examples
  - web
  - docs
  - statechart
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
## 目标与范围

基线 `1538182`。让读者能跑通正常、异常和取消路径，并从事件轨迹看懂重入、分支和类型约束。下面是可独立立项的候选，先使用现有语法和 XState v6。只登记示例方向，不改变编译器语义，也不启动 DRAFT-16 的训练实验。

### 先翻新两个基础示例

1. [异步订单](../../examples/models/basics/order-flow.sc)。示例索引写了重试，当前普通自转移只记录失败，不会重启扣款。建议用独立的 `[ruleset mayRetry]` 判断 `ctx.retryCount < 2`，显式写 `_ => false`，通过 `reenter` 重启调用，并用 `assign { retryCount = ctx.retryCount + 1 }` 维护唯一计数。移除 Web 宿主的重复计数。以可安全重试的模拟失败为例，避免把业务拒付也当成可重试错误。核对首次成功、重试成功、连续失败最多调用三次、审批超时和取消后无新调用。把现有非重入反例保留在独立夹具，迁移 [Actor 断言](../../packages/statechart-compiler/tests/invoke-consumer.mts.txt) 和 [IR 断言](../../packages/statechart-compiler/tests/ir.test.ts)。
2. [订单风控](../../examples/models/basics/risk-order.sc)。用 `ctx.blacklisted` 直接判定，补齐扣款成功事件和 `paid` 终态，覆盖直接通过、人工复核后通过、拒绝及取消。评估用机器 `input` 注入风险预设，移除 [Web 宿主](../../apps/web/src/main.ts) 中改写并恢复初始快照的绕法。保留原有风险策略、阈值与分支顺序。

### 再评估紧凑的综合示例

候选 PatrolBot 为约 60–80 行的巡检机器人。用算术更新能量，用 `count` 或 `sum` 汇总进度。通过组合宿主守卫检查设备联锁，另用独立规则守卫检查返航余量。探测调用使用 `onDone -> match event.output`，用 `where` 收窄可选读数，区分缺值、读数为 0、业务拒绝和调用失败。设计一条可执行但有风险的路径，保留可控、可回放的传感器输入。若 DRAFT-16 后续选用它，可从前后进度差和 `matchedArms` 计算奖励，避免重复计分。模型本身不依赖学习器、MCP 或新语法。

### 专题与已有对照

- **强类型子机与状态契约。** 候选为同目录父子机，子机返回具名 ADT 或 `Result<T, E>`，父机用 `onDone -> match event.output` 解构，成功臂保存凭据后进入 `state Settled where { receipt: string }`。对照漏赋值或写入 `null` 时的诊断，展示 `where` 只约束、不赋值。业务失败与调用异常分开验证。也可为 TASK-58 提供跨文件子机、变体和字段导航样本。
- **保留支付查询。** [payment-check.sc](../../examples/models/features/payment-check.sc) 保存完整回包供 [Web](../../apps/web/src/payment-check.ts) 展示，现有测试还覆盖容器完成和 `choice`。与只需即时分流的 [stock-reservation.sc](../../examples/models/features/stock-reservation.sc) 配对说明。
- **优先复用已有覆盖。** [支付路由](../../examples/models/features/payment-routing.sc) 已演示并行区域汇聚，[履约](../../skills/stateclause/examples/fulfillment.sc) 同时覆盖深历史，[文档编辑器](../../examples/models/features/document-editor.sc) 可对比浅、深历史。先改善示例入口与操作指引，避免重复建模。

## 立项时核对

各批按影响同步示例索引、Web 操作与日志、生成物、手册及独立 Skill。用真实 Actor 断言调用次数、取消和终态，检查原有覆盖未丢失。多机示例用 `emit-pkg` 验证 Pure / Effect 双入口严格类型和运行行为。待确定每批交付范围，PatrolBot 是否作为 RL 环境仍由 DRAFT-16 裁定。
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
第一批异步订单与风控示例已拆出为 TASK-80。此草稿继续跟踪 PatrolBot 和强类型子机、状态契约等后续示例，DRAFT-16 的实验仍单独裁定。

### PatrolBot 候选设计（TASK-80、TASK-58 完成后，尚未立项）

先用两处巡检点和可回放的传感器响应验证现有语言。相较网格地图，两个点已经能暴露重复计分和返航余量的边界，且可逐步手算。若要比较绕路成本，再引入位置和路径。首版建议用 Actor 脚本输出事件、能量、进度和命中臂，暂不做 Web 页面。

- 从能量 4 开始，启动时以组合守卫检查设备在线且未锁定。A、B 各有独立探测事件，进入同一调用态，以状态参数区分目标。每次启动探测扣 1，使用独立规则守卫保留 1 点返航能量。只剩 1 时探测不可用，仍可返航。重复探测合法，但会耗尽完成任务的机会。
- 用受控 Actor 返回 `Result<Reading, Refused>`，`Reading` 含可选数值。通过 `onDone -> match event.output` 和 `where` 区分 0、缺键、显式 `undefined` 和越界值。只有有效读数首次到达才置位。业务拒绝、调用失败、取消分别记录，迟到结果不得加分。
- 用 `strategy count` 数已完成的点。回放 A(0)、A(0)、B(5)、返航，能量应为 4 → 3 → 2 → 1 → 0，进度为 0 → 1 → 1 → 2 → 2。对照把 B 换成缺读数，预期只完成 1 点且可安全返航。比较每步新增的 `ruleId` 和进度差，避免重复奖励。

记录这次建模是否真有完全相同的事件分支（DRAFT-17，目标参数不同不能直接合并）、提取 `facts` 后是否仍需重复规则（DRAFT-18）、读数及能量边界校验重复在哪些写入点（DRAFT-19）。DRAFT-16 只评估稳定观测、动作掩码与可回放性，训练、桥接和实验选型另议。
<!-- SECTION:NOTES:END -->
