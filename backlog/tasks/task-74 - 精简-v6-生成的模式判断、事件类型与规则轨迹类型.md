---
id: TASK-74
title: 精简 v6 生成的模式判断、事件类型与规则轨迹类型
status: To Do
assignee: []
created_date: '2026-12-24T17:33:57Z'
updated_date: '2026-12-24T17:35:46Z'
labels:
  - compiler
  - codegen
  - emit-pkg
dependencies: []
references:
  - packages/statechart-compiler/src/v6/rules.ts
  - packages/statechart-compiler/src/v6/emit.ts
  - packages/statechart-compiler/src/v6/types.ts
  - packages/statechart-compiler/tests/count-consumer.mts.txt
  - packages/statechart-compiler/tests/nested-patterns.test.ts
  - examples/bundles/README.md
documentation:
  - docs/adr/0013-count-strategy.md
  - docs/adr/0016-optional-value-narrowing.md
priority: high
type: enhancement
ordinal: 81000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
承接 TASK-54、TASK-59。以 60f2ec3 的 7 个 Web 机器为基线，fog-harbor 有 5 对、payment-check 有 4 对相邻同参 `Object.hasOwn`。v6/rules.ts:149–167 在嵌套内建模式和载荷实参上各加一次。`$matchTag` 只检查标记，仍需一处自有键校验。普通模式还应核对 `isSome / isOk / isErr` 自带的检查。不可跨读取或分支合并检查。

fog-harbor.machine.ts:430 附近的两个 `Option.None` 判断仍有 IIFE。TASK-73 的 `where` 分支依赖局部控制流。只内联能保持单次读取与短路的简单判断。7 个文件中，零参事件类型共带有 49 处冗余的 `& {}`，来源包括 emit.ts:211 和 types.ts:335。effect-example/src/core.ts:166 的零参 Timeout 还带有多余的逗号和空格。rules.ts:591–594 的 count 特化保护旧消费者，可考虑带默认策略参数的 `$Trace`。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 内建嵌套模式每次仅检查一次所需载荷键。覆盖通配、缺键、继承键、显式 undefined 和有副作用的 getter，保留首次读取、短路与命中轨迹。
- [ ] #2 无绑定、无 where、无需共享读取的简单 is 条件可直接发射为表达式。含嵌套、遮蔽、局部收窄的规则、match、choice 在严格 TS 和运行时仍等价。
- [ ] #3 事件联合和转移参数的零参事件均无多余 & {}，零参 error 和 data 构造器无空占位分隔符，有参形状保持兼容。
- [ ] #4 消除逐个 count 规则的 Omit 样板，tests/count-consumer.mts.txt:39–40 的旧四策略联合及 count 字面量赋值无需修改，双入口严格编译通过。
- [ ] #5 从生成器刷新 Web 和示例包，以同一输入核对 generate、emit-pkg、--effect、公开类型、代码行数及 examples/bundles 的 JS 与 gzip。通过回归、verify 和 check-generated。
<!-- AC:END -->
