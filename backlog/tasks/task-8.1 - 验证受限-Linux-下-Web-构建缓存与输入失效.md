---
id: TASK-8.1
title: 验证受限 Linux 下 Web 构建缓存与输入失效
status: To Do
assignee: []
created_date: '2026-12-22T03:07:02Z'
labels: []
dependencies: []
references:
  - apps/web/vite.config.ts
parent_task_id: TASK-8
priority: high
ordinal: 19000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
复现 seccomp_unotify 初始化失败，对比局部关闭自动追踪与显式声明输入，避免全局禁用缓存。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 冷构建与重复构建均可完成，记录缓存命中和无缓存结果
- [ ] #2 修改 .sc 和生成器分别触发正确重建，未变更 Langium 输入时保留缓存
<!-- AC:END -->
