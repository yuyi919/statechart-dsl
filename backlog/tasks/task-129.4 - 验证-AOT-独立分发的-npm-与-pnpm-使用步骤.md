---
id: TASK-129.4
title: 验证 AOT 独立分发的 npm 与 pnpm 使用步骤
status: To Do
assignee: []
created_date: '2027-01-01T19:13:28Z'
labels:
  - dx
  - packaging
  - docs
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/11
  - packages/statechart-compiler/src/cli/package-layout.ts
documentation:
  - docs/EMIT-PKG.md
parent_task_id: TASK-129
priority: medium
type: docs
ordinal: 134000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
负责 EMIT-PKG 中的分发示例。下游需要脱离本仓 workspace 验证产物，避免依赖仓内提升的依赖或隐藏脚本。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 从同一份最小模块生成独立包，分别在 npm 与 pnpm 的干净消费目录完成安装、类型检查和 Actor 运行。
- [ ] #2 给出可复现的版本、命令、入口及必要运行时依赖，指出宿主绑定与生成物归属，无须对外发布。
<!-- AC:END -->
