---
id: TASK-42
title: 统一构造器解析、嵌套模式绑定与穷尽性检查
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T10:54:01Z'
updated_date: '2026-12-22T11:22:08Z'
labels:
  - adt
  - language
  - validation
dependencies:
  - TASK-41
references:
  - packages/statechart-compiler/src/language/statechart.langium
  - packages/statechart-compiler/src/language/machine-values.ts
  - packages/statechart-compiler/src/language/statechart-validator.ts
  - packages/statechart-compiler/src/language/choice.ts
  - packages/statechart-compiler/src/ir/lower.ts
  - packages/statechart-compiler/src/v6/rules.ts
  - packages/statechart-compiler/src/runtime/live-rules.ts
  - packages/statechart-compiler/tests/choice-validation.test.ts
documentation:
  - docs/dsl-syntax.md
type: enhancement
ordinal: 58000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
事件 match 目前按构造器名称判断覆盖，choice 会区分部分覆盖，位置参数还不能递归解构。先用已有 data 和 newtype 验证共享的构造器解析、模式检查与绑定语义，给后续内建类型和 error 提供一致的入口。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 `match`、`choice` 和 `is` 可解析位置嵌套与具名嵌套，保留已有字面量、通配符和裸绑定。位置上的 `Timeout` 按变量绑定，`Timeout()` 按无参构造模式解析。使用现有类型验证递归，具体错误类型由 TASK-44 补齐。
- [x] #2 主体类型经过别名、联合和嵌套载荷仍能约束绑定变量。不存在的构造器、错误归属、非法实参、未知字段和重复绑定均有定位准确的诊断。
- [x] #3 事件 `match` 与 `choice` 对同一有限类型的覆盖判断一致。单个载荷字面量不能覆盖整个变体，后续同变体通用分支合法，漏分支、完整重复及通配符后不可达分支可诊断。`is` 只做条件匹配。
- [x] #4 已有模型通过回归。匹配成功的绑定在合法作用域可读，失败路径不泄露局部变量。浏览器与 AOT 的嵌套匹配一致，真实 Actor 验证 `match` 和 `choice` 各自只求值一次，`choice` 仍禁止动作。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
先以 data、newtype 补位置递归、别名与部分覆盖反例。统一构造模式解析、类型约束和覆盖判断，接通 IR、AOT 与浏览器。以真实 Actor、差分及编译器回归验证绑定范围和单次求值，独立审查复验。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
集成 6627852 后格式、类型及编译器 445 项通过。独立反例发现同标签 newtype、嵌套字段、具名原始守卫、自有字段与记录覆盖问题，补回归修复后再验。

两轮修复补齐具名守卫、同标签排除、嵌套路径、记录覆盖与自有字段，重生成两个 Web 样例。3ef4d55 独立复验 101 项通过，主树 verify 16/16、501 项通过，漂移与 diff 检查通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
递归位置和具名模式共用构造器解析及覆盖矩阵，验证别名绑定、部分覆盖、作用域和双端匹配，真实 Actor 证明事件与 choice 各求值一次。
<!-- SECTION:FINAL_SUMMARY:END -->
