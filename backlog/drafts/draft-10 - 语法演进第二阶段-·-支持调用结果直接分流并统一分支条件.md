---
id: DRAFT-10
title: 语法演进第二阶段 · 支持调用结果直接分流并统一分支条件
status: Draft
assignee: []
created_date: '2026-12-23T10:06:35Z'
labels:
  - dsl
  - syntax
  - routing
  - guards
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
源自 Issue #4、#2。基线 `8882298`，见本地交接稿 `docs/adr/0009-syntax-review-handoff.md`、ADR 0005、0007 及 DRAFT-8。以下写法均为候选，按优先级分别裁定。

## 先解决调用成功后仅为分流而存储结果的问题

现有 `examples/models/features/payment-check.sc` 与 `skills/stateclause/examples/lookup.sc` 均校验通过。前者用 `Routing` 容器组织后续完成动作，后者直接 `onDone -> RouteReply assign { reply = event.output }` 转入 `choice`。现有模型已经能省去中转状态，但仍需把瞬时结果存入上下文。Lookup 的终态复用 `ctx.reply`，这类写入应保留。

优先评估仅在 `invoke` 成功分支增加 `onDone -> match event.output`。比较只为分类和还需复用输出的两个最小模型。选择值先限规则集、`ctx.*` 和当前作用域可读的 `event.*`，暂缓任意表达式。选择值只求一次，按序匹配并校验穷尽性。同一转移的赋值右侧、动作实参读旧快照，目标态读取更新后的值。容器的 `onDone` 没有调用输出。

## 分开验证条件与守卫

- 将模式后的 `where` 扩展至 `match` 与 `choice`。绑定只在本臂条件和右侧可见，条件为假继续尝试后臂。带条件的模式不能独自证明整类值已覆盖。沿用规则臂的 `is … where …`，暂不新增逗号合取或跨 `and/or` 传播绑定。保留 `choice` 禁动作与禁 `reenter` 的约束。
- 分别评估 `[canRetry and not isLocked]` 和 `[ruleset needsReview]`。前者先约定优先级、从左到右短路和宿主调用次数，后者先限定布尔结果，明确缺兜底与重复求值的处理。当前可在宿主实现单个组合守卫，或用已有规则集配合事件 `match` 分类。

## 裁定证据

用真实 Pure / Effect Actor 对照状态、赋值、动作顺序与调用次数。成功交付 `Result.Err` 仍走 `onDone`，调用失败走 `onError`，父机取消不补发完成或错误。覆盖未命中、条件为假和容器完成。CLI 规则求值与浏览器零 `eval` 只对照选择规则及绑定，不代替转移测试。若旧模型生命周期或求值次数变化，保留原写法。按需同步语法及目标手册、LSP、TextMate、VS Code、示例、提示词和独立 Skill。
<!-- SECTION:DESCRIPTION:END -->
