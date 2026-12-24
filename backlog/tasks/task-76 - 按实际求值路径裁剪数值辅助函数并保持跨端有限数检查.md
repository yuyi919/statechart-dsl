---
id: TASK-76
title: 按实际求值路径裁剪数值辅助函数并保持跨端有限数检查
status: Done
assignee:
  - '@codex'
created_date: '2026-12-24T17:34:23Z'
updated_date: '2026-12-24T18:05:38Z'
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
- [x] #1 无实际引用的文件不生成或导入 $finite、$numericResult、$divisor。无算术的常量规则、确定的非数构造路径有精简正例，保留必要的构造实参和动态路径检查。
- [x] #2 规则及事实、轨迹绑定、构造实参、聚合与终态输出覆盖 number、别名、联合、any / unknown 及声明为非数的外部路径。重放 Lookup 反例，保持 -0、非有限数错误、位置、ruleId、短路和单读行为。
- [x] #3 对比 CLI 可表达的输入、零 eval 浏览器、Pure 与 Effect 严格消费和实际执行，避免遗漏共享 core 的导入导出。若裁剪需要改变输入信任边界，保留检查并另提 ADR。
- [x] #4 记录生成源码和相同工具链下 examples/bundles 的 JS / gzip 前后数据。按需刷新生成物，numeric 回归、verify 和 check-generated 通过。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
以 2fbf9a6 为基线，先用常量、空参数构造、事实转取、聚合、算术及动态输出建立正反例。按实际生成点记录辅助函数依赖，区分 core 自用与机器入口所需。仅裁剪能证明已检查或固定非数的值，动态宿主路径始终保留 ADR 0014 保护。重放 Lookup 的非法输入和符号零，核对告警位置、单读、短路和跨端轨迹，复测独立打包及完整门禁。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2fbf9a6 先复现常量规则、聚合、分组与规则独用除法的冗余。按实际可达规则、事实、轨迹和机器入口区分辅助函数需求。仅精简冻结的 Option.None、已检查的分组、确定的事实快照等。局部遮蔽、可变工厂、嵌套属性、宿主输入和轨迹绑定保持检查。真实 Lookup 在浏览器、Pure、Effect 读到 NaN 或 ±Infinity 仍定位 line 7, offset 265 (lookup#0)，-0 归一且 getter 单读。复跑独立审查的 32 个合法模型，单文件和双入口严格编译通过，560 次差分检查、70 次终态 Actor 对照均通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
零动态代码生成环境的 7 文件 95 项 numeric 测试含 CLI 通过。12 份源码 5092 行不变，173083 → 173032 B，FogHarbor 删去 1 处重复标量检查。5 次独立打包测量一致，JS / gzip 相对 TASK-75 全部不变，rules-lookup 939 / 520 B，lookup 102282 / 33272 B，lookup-effect 198423 / 64094 B。干净检出 build:packages、verify（1055 项）、check-generated 通过。
<!-- SECTION:FINAL_SUMMARY:END -->
