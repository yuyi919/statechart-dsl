---
id: TASK-78
title: 拆分机器值校验职责并复用同一轮校验中的静态分析
status: To Do
assignee: []
created_date: '2026-12-24T17:34:54Z'
labels:
  - compiler
  - validation
  - refactor
dependencies: []
references:
  - packages/statechart-compiler/src/language/machine-values.ts
  - packages/statechart-compiler/src/language/statechart-validator.ts
  - packages/statechart-compiler/src/language/fact-types.ts
  - packages/statechart-compiler/tests/validation-boundaries.test.ts
  - packages/statechart-compiler/tests/guard-validation.test.ts
documentation:
  - docs/adr/0012-guard-composition.md
  - docs/adr/0016-optional-value-narrowing.md
priority: medium
type: chore
ordinal: 85000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
基于 TASK-72、TASK-73 后的 60f2ec3。machine-values.ts:398–1015 的 checkMachineValues 仍耦合类型与作用域、事实和规则、初始化、调用及转移。FactTypes 已在 fact-types.ts 独立维护事件投影，旧的过滤 undefined 问题已修复。machine-values.ts:140、335、406、922 和 statechart-validator.ts:284–325 重复判断部分机器特性并遍历 AST。量化实际重复后，按职责复用分析，避免把所有校验器塞进一个可变缓存。

保持 ADR 0012 与 ADR 0016 的现状，先固定旧语法触发器的诊断矩阵。是否收紧旧模型另见 DRAFT-12 的兼容性裁定，不能在纯重构中改变诊断或重写旧夹具。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 固定 checkOperations、checkInit、strictTransitions 及局部数值检查的触发对照。覆盖普通与组合守卫、未使用的 error、初始化、触发器字段、子机及同目录符号变更，记录 CLI、LSP、浏览器与双目标严格编译的现有差异。
- [ ] #2 拆出可独立验证的作用域、事实与规则、初始化、转移与调用职责。复用已存在的 FactTypes、ValueTypes 和 StateEntry，各检查的诊断归属清晰，缺键和局部证明不跨作用域。
- [ ] #3 在代表性大机器和小模型上记录实际遍历次数和校验耗时的前后对照。共享分析限定在有效文档版本内，复测编辑、跨文件类型增删和语法恢复，避免旧诊断、重复诊断或陈旧缓存。
- [ ] #4 保留诊断码、级别、位置及既有接受边界。以 validation-boundaries、guard-validation、optional-projection、where-narrowing、Q16 和完整 verify、check-generated 验收，结构改动不产生语言或生成物差异。
<!-- AC:END -->
