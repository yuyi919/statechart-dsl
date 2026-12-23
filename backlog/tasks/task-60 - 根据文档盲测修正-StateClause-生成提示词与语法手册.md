---
id: TASK-60
title: 根据文档盲测修正 StateClause 生成提示词与语法手册
status: Done
assignee:
  - '@codex'
created_date: '2026-12-23T08:37:56Z'
updated_date: '2026-12-23T08:44:13Z'
labels:
  - docs
  - compiler
dependencies: []
references:
  - packages/statechart-compiler/prompts/statechart-system-prompt.md
  - docs/DSL-SYNTAX.md
type: docs
ordinal: 71000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
根据维护者反馈核对 TASK-57 后的类型限制和槽位歧义，按当前校验器的实际行为说明缺失值、名义错误、数组与 choice 规则。只改写作指导和对应回归检查。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 生成提示词消除覆盖内建 ADT 的旧说法，说明 fails 独立分块、可省字段与可空字段和 Option、公开签名中错误类型的间接引用。
- [x] #2 语法手册说明数组写法与适用范围，两份文档区分普通 first 和用作 choice 选择值时缺少兜底的诊断级别。
- [x] #3 用真实 CLI 正反例核验关键结论，指南测试与仓库验收通过，更新 master。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 对照当前 master 的提示词、语法手册与校验器，使用独立临时 .sc 在真实 CLI 核验 first/choice、数组、fails、错误可见性等边界。
2. 复现旧提示词与文档缺口，在既有章节精简修订，核对 MCP 暴露的指南和示例。
3. 执行针对性验证和全仓验收，核对生成文件并将文档、回归检查和任务记录直接提交到 master。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
基于 48dd5e3，用 18 个临时模型核验 validate --json 的错误和警告数。普通 first 缺 _ 时为 1 条警告，显式或默认 first 用作 choice 的选择值时另有 1 条错误，即使布尔分支穷尽也会发生。string[] 与 Array<string> 可双向传参，Array 少传或多传类型参数会报错。已验证分开声明 fails、公开签名经别名和数组引用私有错误、内建类型重定义、可空值和 Option 的正反例。

实际运行 check、generate、eval 和 emit-pkg。名义错误 Timeout() 求值得到只有 _tag 的对象。默认包可在没有服务映射时生成，声明 requires Billing 时，--effect 缺少映射会报错，补齐后通过。组合模型的 Option.Some(0) 命中，生成的单机 TypeScript 通过严格检查。

指南回归先复现提示词缺拆块写法、手册缺 Array<string> 两个失败，更新后 120 项定向测试通过。提交 9bb31c4 通过 pnpm run verify 的 24 个任务和 703 项测试，包括隔离安装后的 MCP 指南校验。node scripts/check-generated.mjs 与 git diff --check 通过。未重新开展独立模型盲测。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
同步修正生成提示词和语法手册，删除与内建保护冲突的旧表述，补齐字段语义、错误可见性、分块写法和路由诊断。指南测试同时用 string、string[] 与 Array<string> 编译并执行 collect 示例。未改变语言或生成器行为。
<!-- SECTION:FINAL_SUMMARY:END -->
