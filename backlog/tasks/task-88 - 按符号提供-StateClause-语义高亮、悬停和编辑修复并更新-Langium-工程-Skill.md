---
id: TASK-88
title: 按符号提供 StateClause 语义高亮、悬停和编辑修复并更新 Langium 工程 Skill
status: In Progress
assignee: []
created_date: '2026-12-26T17:22:23Z'
labels:
  - lsp
  - vscode
  - langium
dependencies: []
priority: medium
ordinal: 93000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
在 TASK-58 和 ADR 0017 的符号及作用域上完善桌面编辑体验。优先语义高亮、Hover、两种迁移 Quick Fix、增量诊断码及上下文补全。登记格式化与其他未覆盖项的后续验证路线，不改变语言语义。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 工程 Skill 控制在 80–110 行，描述实际语法、作用域、校验、Provider 与验证流程。
- [ ] #2 标准语义 token 逐段处理限定名、上下文词、声明和引用，Hover 复用符号提供签名，覆盖部分输入与同目录跨文件。
- [ ] #3 补齐分臂分隔符和旧 failure 的受限修复、稳定诊断码与可确定的补全，保留原快速修复。
- [ ] #4 通过 Langium 服务、文档漂移、构建和 VS Code 实装复验，说明增量范围和后续计划。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 核对服务和基线，按符号和精确 CST 范围补测试。
2. 分开实现语义高亮、悬停、修复及补全，核对合法/恢复态、命名空间与跨文件。
3. 更新工程 Skill 与扩展指南，验收桌面编辑、测试与全量构建。
<!-- SECTION:PLAN:END -->
