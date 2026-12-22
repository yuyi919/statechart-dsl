---
id: TASK-5
title: 恢复工作区冻结安装和 CI 验证
status: Done
assignee:
  - '@codex'
created_date: '2026-12-21T11:25:15Z'
updated_date: '2026-12-21T11:26:45Z'
labels: []
dependencies: []
ordinal: 11000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
master 冻结安装失败，检查任务图、静态检查和生成产物。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 冻结安装通过
- [x] #2 verify 通过且 packages 无漂移
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
复现 TASK-3 和 TASK-4 的共同验证阻塞，更新锁文件、类型和任务图，重新生成并核验产物，按 CI 从干净目录运行。
<!-- SECTION:PLAN:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
同步 Web 编译器依赖分类和生成文件，修正诊断文本、语法覆盖统计、界面类型与任务图预期。Linux 干净目录冻结安装通过，verify 14/14，测试 48/48，包和生产冒烟通过，packages 与 Web 生成文件无漂移。Chromium 验证情绪刺激评估。Windows 留待 CI 验证。
<!-- SECTION:FINAL_SUMMARY:END -->
