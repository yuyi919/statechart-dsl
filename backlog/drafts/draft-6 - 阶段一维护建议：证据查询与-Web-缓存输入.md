---
id: DRAFT-6
title: 阶段一维护建议：证据查询与 Web 缓存输入
status: Draft
assignee: []
created_date: '2026-12-22T04:01:15Z'
updated_date: '2026-12-24T18:08:21Z'
labels: []
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
基于 4006700 的非阻断审查。TASK-77 已核销原第 1、2 项，保留两个独立的维护问题。

- 证据查询。在 packages/reasoner/src/evidence.ts 补零前提公理与缺失支持对照，区分 evidenceIds 与 unresolvedIds 均为空和后者非空。测量大事实库下 facts.all() 每次建表的成本，评估 FactBase.getById(id)。
- Web 缓存。若 apps/web 将来直接消费 @stateclause/reasoner，同步补 apps/web/vite.config.ts 的清单与 dist 输入，实测修改后的缓存失效。
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
TASK-77 已将 agent-tools、grammar-coverage 与独立的 live-loader 的 langium 导入置前，并统一 reasoner-facts.ts 中 toReasonerFacts 的分支花括号。原 live-rules.ts 只保留转出。固定 timestamp 的 32 种 FogHarbor 轨迹及证据与拆分前一致。复核 09d615d 时证据查询仍以 facts.all() 建表，Web 也没有直接依赖 reasoner，本次未改变这两处实现。
<!-- SECTION:NOTES:END -->
