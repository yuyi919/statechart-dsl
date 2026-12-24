---
id: TASK-78
title: 拆分机器值校验职责并复用同一轮校验中的静态分析
status: Done
assignee:
  - '@codex'
created_date: '2026-12-24T17:34:54Z'
updated_date: '2026-12-24T18:32:34Z'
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
- [x] #1 固定 checkOperations、checkInit、strictTransitions 及局部数值检查的触发对照。覆盖普通与组合守卫、未使用的 error、初始化、触发器字段、子机及同目录符号变更，记录 CLI、LSP、浏览器与双目标严格编译的现有差异。
- [x] #2 拆出可独立验证的作用域、事实与规则、初始化、转移与调用职责。复用已存在的 FactTypes、ValueTypes 和 StateEntry，各检查的诊断归属清晰，缺键和局部证明不跨作用域。
- [x] #3 在代表性大机器和小模型上记录实际遍历次数和校验耗时的前后对照。共享分析限定在有效文档版本内，复测编辑、跨文件类型增删和语法恢复，避免旧诊断、重复诊断或陈旧缓存。
- [x] #4 保留诊断码、级别、位置及既有接受边界。以 validation-boundaries、guard-validation、optional-projection、where-narrowing、Q16 和完整 verify、check-generated 验收，结构改动不产生语言或生成物差异。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
基于 9aec833 先冻结旧式触发矩阵，验证 CLI、LSP、浏览器与双入口严格类型。独立工作树对所有 .sc、文档和测试中实际解析的夹具做强制开启检查的反事实盘点，按新增、替换诊断和原已非法分类，此改动不进入分支。正式实现按作用域、事实与规则、初始化、转移及调用拆分，一份机器分析限当次校验，保留原阈值和归属。比对冷热影响、遍历次数、编辑与模块回归；盘点写入 docs/discussions 并关联 DRAFT-12。复跑各专项、全量验证及独立审查，核对诊断、IR 和生成物零差异。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
machine-values.ts 从 1,015 行收至 100 行。分析结果只在 Langium 文档校验开始和结束之间按 acceptor、机器共享，取消时可弱回收。独立审查发现的直接调用复用 acceptor 问题已先复现再修正，公开方法在文档钩子外每次重新分析。专测 13 文件 195 项，另核对 377 组恢复输入及 8 次取消。真实 stdio LSP、CLI、禁字符串代码生成的内存模块校验 51 例和 10 次编辑无重构差异。公开浏览器只读主文件，43 例单文件一致，8 例多文件中 7 例因缺依赖与完整模块有别。26 例能生成的故意错配对照中 10 例双端严格 TS 通过、16 例双端拒绝。
以 9aec833 为对照，按机器起点计 AstUtils.streamAllContents，普通小模型 11 → 1 次、产出 275 → 25 个后代，FogHarbor 10 → 1 次、4,949 → 517 个后代。其他子树扫描及按索引检查另计。Linux x64 Node 26.15.0，禁用字符串代码生成，10 组独立进程交替先后，预热 18 次，每组小模型 120 次 / 大模型 35 次，取组内中位数再取中位数。单次热校验分别 0.396 → 0.259 ms、6.030 → 3.815 ms，含解析 0.939 → 0.711 ms、13.979 → 10.094 ms。首调用各只有 5 对，噪声较大，不外推。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
拆分作用域、模式、规则、初始化、转移和宿主调用，保留旧校验门槛。1,559 组校验输入含 125 组恢复态诊断零差异，32 份受版本管理的模型 IR 和发射摘要相同。模拟全开不影响 32 份模型，新增拒绝 5 组，另 9 组原有错误诊断改变。已在 docs/discussions/2026-12-24-validation-boundaries.md 列出全部受影响测试、严格 TS 和宿主额外字段的实测绕法，DRAFT-12 保持待裁定。干净检出 build:packages、verify（103 文件 1,063 项、隔离包及生产冒烟）、check-generated 均通过。
<!-- SECTION:FINAL_SUMMARY:END -->
