---
id: TASK-4.6
title: 接入 LangiumDocumentAnalyzer 并区分有效样例和特性覆盖率
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T03:07:39Z'
updated_date: '2026-12-22T04:05:25Z'
labels:
  - langium-ai
  - testing
dependencies: []
references:
  - packages/statechart-compiler/src/runtime/grammar-coverage.ts
parent_task_id: TASK-4
priority: medium
ordinal: 24000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
本地 46 项 AST 特性和官方 82 条语法规则口径不同。六样例实测缺 ML_COMMENT，当前错误文档也能贡献命中。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 复用真实语言服务，分别报告规则、频次、多样性与领域特性，列出遗漏和统计范围
- [x] #2 多行注释样例补齐盲区，错误文档单独列示且不能提高有效覆盖率
- [x] #3 分析依赖仅用于开发评测，浏览器和生产 MCP 不引入该工具链
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
先复现无效文件贡献特性。使用开发依赖 6.0.1 与真实服务统计六样例并补多行注释，验证无效文件隔离及生产依赖。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
复现错误样例误计 FinalState 和 ML_COMMENT 缺失。3bbceed 增加 PathTail，当前分母为 83。开发依赖 langium-ai-tools 6.0.1，显式禁用间接依赖 esbuild 安装脚本，冻结安装通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
六样例命中 83/83 语法规则及 46/46 领域特性。coverage 3/3，verify 14/14，编译器及 Web 制品未发现分析器依赖。
<!-- SECTION:FINAL_SUMMARY:END -->
