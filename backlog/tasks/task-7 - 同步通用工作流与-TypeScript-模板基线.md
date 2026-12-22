---
id: TASK-7
title: 同步通用工作流与 TypeScript 模板基线
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T02:55:11Z'
updated_date: '2026-12-22T02:56:05Z'
labels: []
dependencies: []
ordinal: 18000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
沿用 TASK-4.1 的 Langium 专项工具和 TASK-5 的冻结安装门禁。同步 workflow-skills d65671d 的五项工作流及 ts-workspace-template 26cc76a 的共用工具版本。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 五项工作流及许可与上游一致，仓库内能发现且保留项目规则
- [x] #2 对齐 Node 下限和四项模板依赖，冻结安装通过，默认分支通过完整无缓存验证
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
核对来源及分支，更新路由和固定版本，重新生成锁文件。核验工作流副本与链接，运行冻结安装、完整验证及分支差异检查。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
五个目录与上游逐文件相同，路由链接有效。Node 26.15.0、pnpm 12.29.0 两边冻结安装通过，锁文件只更新四项 specifier。当前环境 pnpm run verify 因 Web 自动缓存追踪所需 seccomp_unotify 权限中止。pnpm exec vp run --no-cache verify:workspace 在 master 完成 14/14、48 项测试通过；测试分支 48 项通过、仅 TASK-6.1 至 TASK-6.5 预期失败。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
同步仓内工作流、许可、路由、Node 下限和依赖基线。保留原有 DSL 配置、任务缓存和回归用例。
<!-- SECTION:FINAL_SUMMARY:END -->
