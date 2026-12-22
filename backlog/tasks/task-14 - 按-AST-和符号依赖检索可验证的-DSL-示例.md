---
id: TASK-14
title: 按 AST 和符号依赖检索可验证的 DSL 示例
status: To Do
assignee: []
created_date: '2026-12-22T03:08:07Z'
labels:
  - langium-ai
  - compiler
dependencies: []
references:
  - apps/web/statecharts
priority: low
ordinal: 28000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
评估 ProgramMapper 和 splitByNode，按语法特性从现有样例选取片段及其依赖，供生成和 MCP 查询复用。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 能定位 facts、多策略、parallel 和 invoke，返回稳定排序、来源和相关声明，空匹配不编造结果
- [ ] #2 组合后的最小样例通过编译器验证，离线测试覆盖缺依赖和名称冲突
<!-- AC:END -->
