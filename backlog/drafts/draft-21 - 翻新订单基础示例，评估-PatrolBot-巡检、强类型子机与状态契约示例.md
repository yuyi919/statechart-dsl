---
id: DRAFT-21
title: 翻新订单基础示例，评估 PatrolBot 巡检、强类型子机与状态契约示例
status: Draft
assignee: []
created_date: '2026-12-26T07:09:41Z'
updated_date: '2026-12-26T09:05:18Z'
labels:
  - examples
  - web
  - docs
  - statechart
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
## 已拆出的批次

- 第一批 TASK-80 已完成[异步订单](../../examples/models/basics/order-flow.sc)及[订单风控](../../examples/models/basics/risk-order.sc)翻新。有限重试、成功终态和原有非重入反例由该任务跟踪。
- 第二批 TASK-81 已实现 [PatrolBot](../../examples/models/patrol-bot/patrol-bot.sc) 与[双入口回放](../../examples/packages/patrol-bot/src/replay.ts)。`pnpm run example:patrol` 可直接运行。观测、动作掩码和进度归因见 DRAFT-16，语法需求证据见 DRAFT-17、DRAFT-18、DRAFT-19。未新增 Web 页面或 RL 训练。

### 待裁定的下一批

优先评估强类型子机与状态契约示例，先使用现有语法和 XState v6。其余对照优先完善已有示例指引。

- **强类型子机与状态契约。** 候选为同目录父子机，子机返回具名 ADT 或 `Result<T, E>`，父机用 `onDone -> match event.output` 解构，成功臂保存凭据后进入 `state Settled where { receipt: string }`。对照漏赋值或写入 `null` 时的诊断，展示 `where` 只约束、不赋值。业务失败与调用异常分开验证。也可为 TASK-58 提供跨文件子机、变体和字段导航样本。
- **保留支付查询。** [payment-check.sc](../../examples/models/features/payment-check.sc) 保存完整回包供 [Web](../../apps/web/src/payment-check.ts) 展示，现有测试还覆盖容器完成和 `choice`。与只需即时分流的 [stock-reservation.sc](../../examples/models/features/stock-reservation.sc) 配对说明。
- **优先复用已有覆盖。** [支付路由](../../examples/models/features/payment-routing.sc) 已演示并行区域汇聚，[履约](../../skills/stateclause/examples/fulfillment.sc) 同时覆盖深历史，[文档编辑器](../../examples/models/features/document-editor.sc) 可对比浅、深历史。先改善示例入口与操作指引，避免重复建模。

## 立项时核对

各批按影响同步示例索引、Web 操作与日志、生成物、手册及独立 Skill。用真实 Actor 断言调用次数、取消和终态，检查原有覆盖未丢失。多机示例用 `emit-pkg` 验证 Pure / Effect 双入口严格类型和运行行为。待确定每批交付范围，PatrolBot 是否作为 RL 环境仍由 DRAFT-16 裁定。
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
### 首版设计记录（已拆出 TASK-81）

TASK-80 和 TASK-58 完成后选定双点巡检。下面保留立项时的路线与取舍，实际交付和验收记录见 TASK-81。

先用两处巡检点和可回放的传感器响应验证现有语言。相较网格地图，两个点已经能暴露重复计分和返航余量的边界，且可逐步手算。若要比较绕路成本，再引入位置和路径。首版建议用 Actor 脚本输出事件、能量、进度和命中臂，暂不做 Web 页面。

- 从能量 4 开始，启动时以组合守卫检查设备在线且未锁定。A、B 各有独立探测事件，进入同一调用态，以状态参数区分目标。每次启动探测扣 1，使用独立规则守卫保留 1 点返航能量。只剩 1 时探测不可用，仍可返航。重复探测合法，但会耗尽完成任务的机会。
- 用受控 Actor 返回 `Result<Reading, Refused>`，`Reading` 含可选数值。通过 `onDone -> match event.output` 和 `where` 区分 0、缺键、显式 `undefined` 和越界值。只有有效读数首次到达才置位。业务拒绝、调用失败、取消分别记录，迟到结果不得加分。
- 用 `strategy count` 数已完成的点。回放 A(0)、A(0)、B(5)、返航，能量应为 4 → 3 → 2 → 1 → 0，进度为 0 → 1 → 1 → 2 → 2。对照把 B 换成缺读数，预期只完成 1 点且可安全返航。比较每步新增的 `ruleId` 和进度差，避免重复奖励。

记录这次建模是否真有完全相同的事件分支（DRAFT-17，目标参数不同不能直接合并）、提取 `facts` 后是否仍需重复规则（DRAFT-18）、读数及能量边界校验重复在哪些写入点（DRAFT-19）。DRAFT-16 只评估稳定观测、动作掩码与可回放性，训练、桥接和实验选型另议。
<!-- SECTION:NOTES:END -->
