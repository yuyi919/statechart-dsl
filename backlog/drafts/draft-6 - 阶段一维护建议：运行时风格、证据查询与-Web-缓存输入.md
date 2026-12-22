---
id: DRAFT-6
title: 阶段一维护建议：运行时风格、证据查询与 Web 缓存输入
status: Draft
assignee: []
created_date: '2026-12-22T04:01:15Z'
updated_date: '2026-12-22T05:54:11Z'
labels: []
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
基于 4006700 的非阻断审查，按相关模块下次变更时评估。
1. agent-tools.ts、grammar-coverage.ts、live-rules.ts 中先导入 langium 等外部包，随后导入相对路径 diagnostics.js。
2. 统一 live-rules.ts 的 toReasonerFacts 内 return、throw 与 else 分支花括号。
3. evidence.ts 补零前提公理与缺失支持对照，区分两个集合均为空与 unresolvedIds 非空。测量大事实库下 facts.all() 每次建表的成本，评估 FactBase.getById(id)。
4. 若 Web 将来直接消费 @stateclause/reasoner，同步补 apps/web/vite.config.ts 的清单和 dist 输入，实测修改后缓存失效。
<!-- SECTION:DESCRIPTION:END -->
