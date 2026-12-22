---
id: TASK-4.6
title: 接入 LangiumDocumentAnalyzer 并区分有效样例和特性覆盖率
status: To Do
assignee: []
created_date: '2026-12-22T03:07:39Z'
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
- [ ] #1 复用真实语言服务，分别报告规则、频次、多样性与领域特性，列出遗漏和统计范围
- [ ] #2 多行注释样例补齐盲区，错误文档单独列示且不能提高有效覆盖率
- [ ] #3 分析依赖仅用于开发评测，浏览器和生产 MCP 不引入该工具链
<!-- AC:END -->
