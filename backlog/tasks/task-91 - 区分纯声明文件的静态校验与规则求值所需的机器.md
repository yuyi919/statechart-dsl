---
id: TASK-91
title: 区分纯声明文件的静态校验与规则求值所需的机器
status: Done
assignee: []
created_date: '2026-12-26T16:59:37Z'
updated_date: '2026-12-26T18:38:27Z'
labels:
  - validation
  - mcp
  - browser
dependencies: []
priority: medium
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
### 来源与影响

TASK-4.3、TASK-22、TASK-77，基线 `3d2c164`。[文法](../../packages/statechart-compiler/src/language/statechart.langium) 允许文件只声明类型或服务。[静态校验入口](../../packages/statechart-compiler/src/runtime/agent-tools.ts) 复用[求值装载器](../../packages/statechart-compiler/src/runtime/live-loader.ts)，无机器时会额外报错，影响按文件校验模块的 Agent。

### 复现与临时用法

禁用字符串代码生成，分别输入 `type Id = string`、`services { Mail }` 和 [狼人杀类型文件](../../examples/models/werewolf/types.sc)。CLI `validate` 通过。浏览器 `validateStatechartSource` 与真实 stdio MCP `validate_sc` 均在 1:1 报 `No 'machine' declaration found in source.`，同一文本的 `outlineStatechartSource` 和 `outline_sc` 均通过。反例 `type Bad = Typo` 在各入口都能得到未知类型诊断。

现可用 CLI 校验源文件或模块，也可在内存入口检查 `outline` 的 `ok` 和 `diagnostics`。浏览器和 MCP 仍须显式提供全部依赖文本。实测连同 `payment.sc` 提供 `checkout.sc` 后，父机契约与 CLI 一致。仅声明文件不缺依赖时仍可复现上述差异。

### 待裁定

静态校验是否与求值装载解耦，无机器的合法声明可以返回 `machineName: null`。单独界定空文本与仅注释的期望行为，继续让求值入口要求可选中的机器。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 浏览器和 MCP 的静态校验与 CLI 对齐，纯类型、服务文件无机器时返回 machineName: null，明确空白与注释的行为。
- [x] #2 仍报告实际错误，保留首个机器名称、告警、诊断范围和只读结果。求值与绘图继续要求机器。
- [x] #3 用真实样例、stdio MCP 和禁用动态字符串代码执行的隔离入口验收，更新用户说明。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
承接 DRAFT-26。对照 CLI、outline 与加载器建立失败用例，静态校验复用纯解析校验路径，检查调用方及文档。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
94065eb。CLI、浏览器及 MCP 的校验复用 validationReport。对照类型、服务、空白与注释，均允许 machineName 为 null。真实 examples/models/werewolf/types.sc 通过隔离浏览器包和 stdio MCP，后者与 CLI 报告逐项一致。type Bad = Typo 仍在 1:12–1:16 报 unknown-type，告警计数、首机名称和只读结果保留。绘图与规则求值仍拒绝无机器输入。

839b208 通过 pnpm run build:packages、pnpm run verify（115 文件、1187 测试）和 node scripts/check-generated.mjs。[Ubuntu 与 Windows CI](https://github.com/yuyi919/statechart-dsl/actions/runs/51990788575) 均通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
静态校验不再装载规则运行时。浏览器与 MCP 仍以传入的自包含文本为边界，同目录文件由 CLI 解析。
<!-- SECTION:FINAL_SUMMARY:END -->
