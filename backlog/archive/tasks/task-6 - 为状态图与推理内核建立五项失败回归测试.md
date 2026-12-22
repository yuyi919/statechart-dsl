---
id: TASK-6
title: 为状态图与推理内核建立五项失败回归测试
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T02:38:31Z'
updated_date: '2026-12-22T03:53:35Z'
labels: []
dependencies: []
ordinal: 12000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
仅交付 TDD 红灯用例和可独立复现的缺陷记录。沿用 TASK-3.2 的运行时入口，关联 DRAFT-3 的桥接边界。生产修复留给各子任务。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 五个场景在当前实现上分别因目标断言失败，保留有效输入对照
- [x] #2 逐项记录复现命令、实际与预期结果，核对已有测试
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
保持五个初始红灯断言，先验事件、重名及诊断，再实施 ADR 0004 导出和查询。执行分项测试及全量 verify。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Node 26.15.0、pnpm 12.29.0。pnpm exec vp test run 共 53 项，原有 48 项通过，新增 5 项分别在预期断言失败。vp check、包构建、独立 Web 构建、test:packages 和 test:production 通过。pnpm run verify 在 Web 构建阶段因环境不支持 seccomp_unotify 中止，故分项执行。红灯基线已交付，未修改生产逻辑，待子任务完成后关闭父任务。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
TASK-6.1 至 6.5 均已验证。原五个红灯在不放宽断言的情况下全部转绿。4ca78bd 干净工作树冻结安装，常规及无缓存验证各 14/14，18 个文件 70/70，包及生产冒烟通过，生成文件无漂移。
<!-- SECTION:FINAL_SUMMARY:END -->
