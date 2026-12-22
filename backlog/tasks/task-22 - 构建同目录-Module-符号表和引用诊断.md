---
id: TASK-22
title: 构建同目录 Module 符号表和引用诊断
status: To Do
assignee: []
created_date: '2026-12-22T07:34:37Z'
labels:
  - xstate-v6
  - phase-1
dependencies:
  - TASK-21
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
priority: medium
type: feature
ordinal: 38000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
统一磁盘与编辑器文档的模块解析，保留单文件调用。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 同目录多文件类型与 Machine 可见，重名双定位且邻目录不可见
- [ ] #2 文件增删改能刷新符号，CLI 与 LSP 一致，Web 单文档不隐式读盘
<!-- AC:END -->
