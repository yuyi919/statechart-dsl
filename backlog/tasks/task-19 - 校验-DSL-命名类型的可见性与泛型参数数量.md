---
id: TASK-19
title: 校验 DSL 命名类型的可见性与泛型参数数量
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T04:58:06Z'
updated_date: '2026-12-22T05:00:20Z'
labels: []
dependencies: []
ordinal: 33000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
string2 等误拼类型可绕过 DSL 校验并进入代码生成或浏览器热替换。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 未知类型定位到名称，浏览器拒绝无效热替换
- [x] #2 文件和机器作用域支持前向引用且互不泄漏，嵌套泛型检查参数数量
- [x] #3 手册与 Prompt 说明有效类型及兼容性，既有示例通过验证
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
先在共享验证与浏览器加载路径复现漏报，再按文件及当前 machine 解析声明并检查参数个数。核对样例、同步手册与提示词，运行针对性测试和 pnpm run verify。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
先运行 pnpm exec vp test run validation-boundaries browser-runtime，新增反例 8 项失败，修复后 18 项全部通过。仓库 6 个 .sc 样例仅使用已声明类型、原始类型和 Promise。

pnpm run verify 全部 14 项通过，包括 126 个测试、静态检查、隔离制品和生产冒烟。另用 dist/browser.mjs 的 validateStatechartSource 逐个验证 6 个 .sc 样例，全部零错误。

独立复验 dd1eb51。相同 context 拼写错误在 CLI validate、MCP validate_sc、LSP didOpen 均只报 1 条错误并建议 string（1 基坐标 2:19，LSP 1:18）。check 和 generate 均退出 1 且未生成机器。Chromium 中将 SpeakerId 的 string 改为 string2 后，Playground 定位 L4:21，拒绝热替换并保留 v1。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
共享校验器检查可见类型和参数个数，未知名称存在唯一单字符修正时给出提示。浏览器拒绝无效替换并保留现有版本。手册和系统提示词列出可用类型。旧脚本若引用未声明的外部名称需要迁移，结构兼容性仍由 TypeScript 检查。完整验证通过。
<!-- SECTION:FINAL_SUMMARY:END -->
