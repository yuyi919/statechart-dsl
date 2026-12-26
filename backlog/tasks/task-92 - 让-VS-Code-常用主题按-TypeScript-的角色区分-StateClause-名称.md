---
id: TASK-92
title: 让 VS Code 常用主题按 TypeScript 的角色区分 StateClause 名称
status: In Progress
assignee: []
created_date: '2026-12-26T18:06:08Z'
updated_date: '2026-12-26T18:08:15Z'
labels:
  - lsp
  - vscode
  - highlighting
dependencies: []
ordinal: 94000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
承接 TASK-88 的可见度反馈。对照 VS Code 真实主题，核对 type、data、变体、机器、成员与字段声明和使用位置。补齐缺失的 TextMate 基础着色及语义映射，保留用户主题与显式关闭设置。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 实测 VS Code 下名称声明与引用的主题着色，明确语义与词法回退边界。
- [ ] #2 兼顾注释、字符串、上下文关键字、限定路径与编辑恢复，生成语法有回归验证。
- [ ] #3 验收独立 VSIX，更新扩展使用指南并通过项目门禁。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
独立复核桌面主题的实色和 TypeScript 参照。先加 VS Code 和生成语法回归，再调整语言级语义映射与生成脚本。核对常见主题、关闭语义、高亮与业务语义不变，构建和试装 VSIX。
<!-- SECTION:PLAN:END -->
