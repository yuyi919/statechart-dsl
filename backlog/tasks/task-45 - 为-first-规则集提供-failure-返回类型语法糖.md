---
id: TASK-45
title: 为 first 规则集提供 failure 返回类型语法糖
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T10:54:30Z'
updated_date: '2026-12-22T12:10:08Z'
labels:
  - adt
  - language
  - rules
dependencies:
  - TASK-43
  - TASK-44
references:
  - packages/statechart-compiler/src/language/statechart.langium
  - packages/statechart-compiler/src/language/rule-types.ts
  - packages/statechart-compiler/src/language/statechart-validator.ts
  - packages/statechart-compiler/src/ir/lower.ts
  - packages/statechart-compiler/src/runtime/agent-tools.ts
  - packages/statechart-compiler/src/runtime/live-rules.ts
  - packages/statechart-compiler/src/v6/rules.ts
  - packages/statechart-compiler/tests/rule-differential.test.ts
documentation:
  - docs/SEMANTICS.md
  - docs/dsl-syntax.md
type: feature
ordinal: 61000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
让 `ruleset validate -> Order failure PaymentDeclined | Timeout` 取得与显式 `Result<Order, PaymentDeclined | Timeout>` 相同的有效返回类型。浏览器和工具直接消费 AST，也必须看到该类型。Actor 的 failure 继续描述执行通道。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 默认和显式 `strategy first` 支持 `failure E`，与 `sum`、`max`、`collect` 组合时报静态错误。显式 `collect -> Result<T, E>` 仍按项收集，保持顺序与重复项。
- [x] #2 语义检查、outline 等工具、浏览器与生成器使用同一有效返回类型，降低为既有 `RulesetIR.returnType` 的命名泛型。除源码位置等信息外，显式写法与糖形式产生等价 IR、求值和追踪。
- [x] #3 规则臂须返回合法 Result，包括已正确标型的表达式。拒绝把裸 T 隐式包装成 Ok，不猜测嵌套 Result 的层级。自定义 `Result` 名称冲突时不得绕过既有名称规则。
- [x] #4 `Result.Err(PaymentDeclined(reason))` 和 `Result.Err(Timeout())` 可以按位置嵌套解构。用成功分支与错误联合验证 `is` 绑定、`match` 和 `choice` 的穷尽性、错误分支及单次求值。
- [x] #5 显式 `Err` 是正常求值结果。`first` 缺 `_` 仍为 Warning，作为 `choice` 选择器时必须带兜底。零命中、必填值缺失和步数超限仍按现有求值错误处理，不生成伪造的 Err 或 None。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
先补显式与糖形式对照、非法策略和冲突反例。统一 AST 消费者的有效返回类型，沿用 Result IR，验证浏览器、AOT、outline、错误联合穷尽和 Actor 路由单次求值，保留错误边界。独立审查复验。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
5a68506 独立审查编译器 592 项及 8 组显式/糖对照通过。全仓 verify 16/16、631 项，生成及 diff 检查通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
统一 first failure 的有效返回类型和既有 Result IR，验证 outline、冲突、非法策略、collect、两端轨迹和真实 Actor 单次路由。步数预算按浏览器接口验证。
<!-- SECTION:FINAL_SUMMARY:END -->
