---
id: TASK-1
title: 升级 Langium 3.2 → 4.5 并排查破坏性变更
status: In Progress
assignee: []
created_date: '2026-12-21T04:50:43Z'
labels:
  - deps
  - langium
dependencies: []
priority: medium
type: chore
ordinal: 1000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
pnpm-workspace.yaml catalog 中 langium/langium-cli 停留在 3.2.0，vscode-languageserver 停留在 9.0.1。升级到最新（langium 4.5.0 / langium-cli 4.5.0 / vscode-languageserver 11.0.2，langium 4.5 依赖 vscode-languageserver ~11.0.2），在本地工作树排查升级后编译、代码生成、校验、LSP 入口与测试的破坏性变更；本轮不提交。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 catalog 更新为 langium 4.5.0 / langium-cli 4.5.0 / vscode-languageserver 11.0.2 并 pnpm install 成功
- [ ] #2 langium generate 重新生成 ast/grammar/module 且与源码类型一致
- [ ] #3 vp run test:workspace 全绿或失败项已定位到具体 Langium 4 破坏性变更
- [ ] #4 汇总升级后问题清单与修复方案（不提交）
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 记录升级前基线（当前 19 用例全绿）2. 改 catalog + pnpm install 3. 重跑 langium:generate 与 build:unit 4. 跑测试与 smoke，定位类型/API 破坏点 5. 输出问题清单
<!-- SECTION:PLAN:END -->
