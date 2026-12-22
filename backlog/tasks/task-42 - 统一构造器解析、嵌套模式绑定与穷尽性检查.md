---
id: TASK-42
title: 统一构造器解析、嵌套模式绑定与穷尽性检查
status: To Do
assignee: []
created_date: '2026-12-22T10:54:01Z'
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
- [ ] #1 `match`、`choice` 和 `is` 可解析位置嵌套与具名嵌套，保留已有字面量、通配符和裸绑定。位置上的 `Timeout` 按变量绑定，`Timeout()` 按无参构造模式解析。使用现有类型验证递归，具体错误类型由 TASK-44 补齐。
- [ ] #2 主体类型经过别名、联合和嵌套载荷仍能约束绑定变量。不存在的构造器、错误归属、非法实参、未知字段和重复绑定均有定位准确的诊断。
- [ ] #3 事件 `match` 与 `choice` 对同一有限类型的覆盖判断一致。单个载荷字面量不能覆盖整个变体，后续同变体通用分支合法，漏分支、完整重复及通配符后不可达分支可诊断。`is` 只做条件匹配。
- [ ] #4 已有模型通过回归。匹配成功的绑定在合法作用域可读，失败路径不泄露局部变量。浏览器与 AOT 的嵌套匹配一致，真实 Actor 验证 `match` 和 `choice` 各自只求值一次，`choice` 仍禁止动作。
<!-- AC:END -->
