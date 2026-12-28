---
id: DRAFT-21
title: 翻新订单基础示例，评估 PatrolBot 巡检、强类型子机与状态契约示例
status: Draft
assignee: []
created_date: '2026-12-26T07:09:41Z'
updated_date: '2026-12-28T11:31:59Z'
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

- 第一批 TASK-80 已完成[异步订单](../../../examples/models/basics/order-flow.sc)及[订单风控](../../../examples/models/basics/risk-order.sc)翻新。有限重试、成功终态和原有非重入反例由该任务跟踪。
- 第二批 TASK-81 已实现 [PatrolBot](../../../examples/models/patrol-bot/patrol-bot.sc) 与[双入口回放](../../../examples/packages/patrol-bot/src/replay.ts)。`pnpm run example:patrol` 可直接运行。观测、动作掩码和进度归因见 DRAFT-16，语法需求证据见 DRAFT-17、DRAFT-18、DRAFT-19。未新增 Web 页面或 RL 训练。
- 第三批 TASK-82 已拆出[七人狼人杀](../../../examples/packages/werewolf/README.md)。[主机](../../../examples/models/werewolf/werewolf-game.sc)调用四台短命裁决子机，用具名 ADT 与 `onDone -> match event.output` 接回结果。猎人待命由 `state AwaitShot where { gunner: Seat }` 约束，进入前显式赋值。双入口事件重放、领域事件隔离及 TASK-58 跨文件导航和改名由该任务覆盖。命令为 `pnpm run example:werewolf`。样板量与分层集合观察见 DRAFT-22。

### 剩余候选

- **状态契约反例与异常路径。** 强类型子机已有正例。后续可用猎人入口或支付凭据做漏赋值、写入 `null` 的诊断对照，说明 `where` 只约束、不赋值。按需补充业务失败与调用异常对照，避免再建一套同构父子机。
- **保留支付查询。** [payment-check.sc](../../../examples/models/features/payment-check.sc) 保存完整回包供 [Web](../../../apps/web/src/payment-check.ts) 展示，现有测试还覆盖容器完成和 `choice`。与只需即时分流的 [stock-reservation.sc](../../../examples/models/features/stock-reservation.sc) 配对说明。
- **优先复用已有覆盖。** [支付路由](../../../examples/models/features/payment-routing.sc) 已演示并行区域汇聚，[履约](../../../skills/stateclause/examples/fulfillment.sc) 同时覆盖深历史，[文档编辑器](../../../examples/models/features/document-editor.sc) 可对比浅、深历史。先改善示例入口与操作指引，避免重复建模。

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

### 现有示例复核（3d2c164）

[支付凭据](../../../examples/models/features/payment-status.sc) 的状态契约反例已在 [语法手册](../../../docs/DSL-SYNTAX.md) 给出。实测省略入口赋值或写入 `null` 均拒绝，原例通过。即时分流与 Web 保留回包已有各自用途。另见 DRAFT-27 的可配置狼人杀输入边界。

TASK-57 和 TASK-78 记录的[覆盖夹具](../../../examples/models/features/full-syntax-tour.sc) 仍有 `closed` 不可达警告。若保留它作为告警演示，需要说明意图。若希望样例零诊断，已用临时副本增加 `CLOSE` 事件和 `idle` 中的 `on CLOSE -> closed`，CLI、浏览器零诊断，单文件覆盖仍有 52 项。直接删除终态仅余 51 项。此项独立于 `triage.sc` 为保留空命中证据而刻意保留的 `max` 警告。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
TASK-80、TASK-81、TASK-82 均已完成，覆盖订单、双点巡检和五机编排。保留支付查询、历史态和覆盖夹具的取舍作为示例设计记录。RL 与配置版发牌分别留在 DRAFT-16、DRAFT-27。
<!-- SECTION:FINAL_SUMMARY:END -->
