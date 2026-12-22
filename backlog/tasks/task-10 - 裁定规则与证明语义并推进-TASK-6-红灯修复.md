---
id: TASK-10
title: 裁定规则与证明语义并推进 TASK-6 红灯修复
status: Done
assignee: []
created_date: '2026-12-22T02:56:53Z'
updated_date: '2026-12-22T03:49:45Z'
labels:
  - semantics
  - adr
dependencies: []
references:
  - docs/adr/0004-rule-results-and-evidence.md
priority: high
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
沿用 TASK-6.1 至 TASK-6.5，不重复建缺陷。先独立处理事件字段拼错、同机规则集重名及重复诊断，确认无效更新保留原有 bundle。语义未决项先用最小反例讨论。

- TASK-6.3 应如何查询聚合值 40 并追溯 25、15 两项贡献？比较单独谓词和显式导出模式，考虑现有消费者及 DRAFT-3。
- TASK-6.4 同一绑定出现三条证明时，默认查询返回哪些结果？明确唯一绑定、证明枚举、预算截断和来源追溯之间的关系。

将取舍和兼容性写入 ADR。按已确认契约逐项执行红灯、最小修复、重构，保留有效输入对照及原有 48 项。若更改拟议断言，记录理由。用例和验证通过后逐项回填原任务。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 ADR 用 25 + 15 反例比较独立谓词和显式导出，说明如何查询 40、追溯贡献并兼容已有消费者
- [x] #2 ADR 用 alice 三条证明和 bob 独立事实明确默认绑定、证明枚举、截断及来源追溯，记录兼容性与回退条件
- [x] #3 将确认的契约和断言调整理由回填 TASK-6.3、TASK-6.4，保留原始反例
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
将用户最终裁定与已复现的反例写入 ADR 0004，回填两个原缺陷并核验 API、预算和兼容性。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
由 DRAFT-8 转入。本单只交付语义决策和兼容方案。修复及红绿回归仍由 TASK-6.1 至 TASK-6.5 验收，6.1、6.2、6.5 可独立推进。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
ADR 0004 已采纳并回填 TASK-6.3、6.4。保留原始反例，约定首条证明、预算与递归证据，说明迁移与回退。
<!-- SECTION:FINAL_SUMMARY:END -->
