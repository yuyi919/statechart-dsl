---
id: TASK-9
title: 校准领域术语并更新架构与任务图
status: Done
assignee: []
created_date: '2026-12-22T02:56:53Z'
updated_date: '2026-12-22T03:53:34Z'
labels:
  - docs
  - architecture
dependencies: []
priority: medium
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
docs/ARCHITECTURE.md 与 docs/TASKS.md 仍描述模板的四个包。按实际依赖、公开入口和 vp run --dry-run --json verify:workspace 的任务图更新，明确独立 reasoner、编译器、Web 和宿主边界，标出当前尚未接通的桥接环节。

建议在 docs/GLOSSARY.md 按上下文区分单轮派生事实、规则贡献、聚合结果、持久事实、查询绑定、证明路径和独立证据。在 docs/SEMANTICS.md 记录求值顺序、策略、兜底、错误诊断和热替换行为。用 TASK-6.3 的 25 + 15 和 TASK-6.4 的多条证明作反例，区分现状、候选契约和已决事项。与 DRAFT-3 交叉引用，避免重复规划推理桥接。核对文档中的命令、包名和导出与真实配置一致。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 架构与任务图覆盖现有包和应用，公开入口及依赖与清单和 vp run --dry-run --json verify:workspace 一致
- [x] #2 术语表与语义文档按求值、热替换和推理上下文解释事实、贡献、结论、绑定及证明，列出 TASK-6.3、6.4 反例与未决项
- [x] #3 逐项核对命令和导出，明确已实现与待桥接的边界
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
以 ADR 0004 为准，验证事实导出和物化路径反例、双端默认值、实际任务图与指南，再运行工作区 verify。TASK-4.5 本阶段仅同步兜底与相关示例。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
由 DRAFT-7 转入。引用 TASK-10 的决策状态，桥接范围保留在 DRAFT-3。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
对照包清单、Web 入口及 vp run --dry-run --json verify:workspace，核对八项构建及六项 Web 子图。新增术语表和语义文档，注明未接通的桥接。task-plan 测试通过。
<!-- SECTION:FINAL_SUMMARY:END -->
