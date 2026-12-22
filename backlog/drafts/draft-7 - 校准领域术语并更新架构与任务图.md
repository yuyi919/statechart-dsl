---
id: DRAFT-7
title: 校准领域术语并更新架构与任务图
status: Draft
assignee: []
created_date: '2026-12-22T02:56:53Z'
labels: []
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
docs/ARCHITECTURE.md 与 docs/TASKS.md 仍描述模板的四个包。按实际依赖、公开入口和 vp run --dry-run --json verify:workspace 的任务图更新，明确独立 reasoner、编译器、Web 和宿主边界，标出当前尚未接通的桥接环节。

建议在 docs/GLOSSARY.md 按上下文区分单轮派生事实、规则贡献、聚合结果、持久事实、查询绑定、证明路径和独立证据。在 docs/SEMANTICS.md 记录求值顺序、策略、兜底、错误诊断和热替换行为。用 TASK-6.3 的 25 + 15 和 TASK-6.4 的多条证明作反例，区分现状、候选契约和已决事项。与 DRAFT-3 交叉引用，避免重复规划推理桥接。核对文档中的命令、包名和导出与真实配置一致。
<!-- SECTION:DESCRIPTION:END -->
