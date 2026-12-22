---
id: TASK-8.2
title: 隔离验证 reasoner、编译器及 CLI、LSP、MCP 制品
status: To Do
assignee: []
created_date: '2026-12-22T03:07:37Z'
labels: []
dependencies: []
references:
  - scripts/smoke-packages.mjs
parent_task_id: TASK-8
priority: high
ordinal: 20000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
现有 test:packages 在移走 reasoner 主入口和编译器 browser 入口后仍通过。按实际发布清单构建无源码消费者。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 验证 JS 和声明消费、推理查询、编译生成、浏览器打包求值和 CLI JSON，LSP 与 MCP 完成握手
- [ ] #2 逐个移除入口会使对应检查失败，缺失语法指南时不能把占位文本计为成功
<!-- AC:END -->
