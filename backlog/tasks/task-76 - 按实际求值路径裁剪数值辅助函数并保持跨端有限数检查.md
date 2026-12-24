---
id: TASK-76
title: 按实际求值路径裁剪数值辅助函数并保持跨端有限数检查
status: To Do
assignee: []
created_date: '2026-12-24T17:34:23Z'
updated_date: '2026-12-24T17:35:47Z'
labels:
  - compiler
  - codegen
  - numeric
dependencies: []
references:
  - packages/statechart-compiler/src/v6/numeric.ts
  - packages/statechart-compiler/src/v6/rules.ts
  - packages/statechart-compiler/src/v6/types.ts
  - packages/statechart-compiler/src/v6/emit.ts
  - packages/statechart-compiler/src/runtime/live-rules.ts
  - examples/models/effect-checkout/lookup.sc
  - examples/bundles/README.md
documentation:
  - docs/adr/0014-numeric-expressions.md
priority: medium
type: enhancement
ordinal: 83000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
60f2ec3 的 v6/numeric.ts:21–51 只要存在事实、规则或动态终态就生成整组标量检查。规则常量、已知构造值、已做有限性检查的表达式值得分别核对。应从真实调用点追踪到单文件、共享 core 与双入口导入导出。

声明类型无法保证宿主输入。实测 examples/models/effect-checkout/lookup.sc 的 `ctx.result` 声明为 `Result<Option<string>, Timeout>`，用 JS 传入 `NaN / Infinity` 时，浏览器零 eval 与两个已打包入口均在 `line 7, offset 265 (lookup#0)` 报 `Expected a finite number`，-0 均归一到 0。仅凭静态返回类型删掉 `$numericResult` 会改变 ADR 0014 的行为。当前 `node examples/bundles/measure.mjs` 量得 `rules-lookup` 为 939 B、gzip 520 B。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 无实际引用的文件不生成或导入 $finite、$numericResult、$divisor。无算术的常量规则、确定的非数构造路径有精简正例，保留必要的构造实参和动态路径检查。
- [ ] #2 规则及事实、轨迹绑定、构造实参、聚合与终态输出覆盖 number、别名、联合、any / unknown 及声明为非数的外部路径。重放 Lookup 反例，保持 -0、非有限数错误、位置、ruleId、短路和单读行为。
- [ ] #3 对比 CLI 可表达的输入、零 eval 浏览器、Pure 与 Effect 严格消费和实际执行，避免遗漏共享 core 的导入导出。若裁剪需要改变输入信任边界，保留检查并另提 ADR。
- [ ] #4 记录生成源码和相同工具链下 examples/bundles 的 JS / gzip 前后数据。按需刷新生成物，numeric 回归、verify 和 check-generated 通过。
<!-- AC:END -->
