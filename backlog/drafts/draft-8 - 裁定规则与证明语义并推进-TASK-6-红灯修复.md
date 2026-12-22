---
id: DRAFT-8
title: 裁定规则与证明语义并推进 TASK-6 红灯修复
status: Draft
assignee: []
created_date: '2026-12-22T02:56:53Z'
labels: []
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
沿用 TASK-6.1 至 TASK-6.5，不重复建缺陷。先独立处理事件字段拼错、同机规则集重名及重复诊断，确认无效更新保留原有 bundle。语义未决项先用最小反例讨论。

- TASK-6.3 应如何查询聚合值 40 并追溯 25、15 两项贡献？比较单独谓词和显式导出模式，考虑现有消费者及 DRAFT-3。
- TASK-6.4 同一绑定出现三条证明时，默认查询返回哪些结果？明确唯一绑定、证明枚举、预算截断和来源追溯之间的关系。

将取舍和兼容性写入 ADR。按已确认契约逐项执行红灯、最小修复、重构，保留有效输入对照及原有 48 项。若更改拟议断言，记录理由。用例和验证通过后逐项回填原任务。
<!-- SECTION:DESCRIPTION:END -->
