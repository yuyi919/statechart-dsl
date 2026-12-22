---
id: TASK-27
title: 验收 v6 全链路并切换默认生成目标
status: To Do
assignee: []
created_date: '2026-12-22T07:34:39Z'
updated_date: '2026-12-22T07:44:32Z'
labels:
  - xstate-v6
  - phase-2
dependencies:
  - TASK-26
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
  - docs/ROADMAP.md
priority: medium
type: feature
ordinal: 43000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
仅在现有语义和制品均通过后切换，保留回退说明。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 五个样例、DoorLock、CLI、Web、LSP、MCP、Mermaid 与独立包消费回归通过
- [ ] #2 更新能力表与基线，四层验证可复现，pnpm run verify 和生成漂移检查通过
- [ ] #3 切换默认目标时同步 README.md 和 docs/ARCHITECTURE.md，引用 ADR 0005 并说明已交付的模块与绑定边界
<!-- AC:END -->
