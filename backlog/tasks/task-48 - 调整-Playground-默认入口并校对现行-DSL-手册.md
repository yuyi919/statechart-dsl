---
id: TASK-48
title: 调整 Playground 默认入口并校对现行 DSL 手册
status: Done
assignee:
  - '@codex'
created_date: '2026-12-23T02:44:23Z'
updated_date: '2026-12-23T02:54:48Z'
labels: []
dependencies: []
ordinal: 64000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
默认展示技术示例，保留游戏直达路径，按当前实现核对语法手册。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 默认展示技术示例，游戏可从菜单与原链接进入。
- [x] #2 核对当前语法与手册，修正偏差并验证示例。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
核对路由和入口，按文法、诊断及实际生成核查文档，执行浏览器和仓库回归。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Chromium 1280、320 与离线 390 验证默认页、菜单、游戏直达、切换保留进度及刷新重置。pnpm run verify 的构建、静态检查、包测试通过，664 项中 649 通过，15 项 TestTimeoutError。原阈值 --maxWorkers=1 重跑全部 10 个相关文件加 guides，37/37 通过。独立执行生产 smoke 通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
默认展示交通灯，游戏移入更多示例，保留 #harbor。对照文法与 v6 生成核对语法手册及 MCP 提示，补充声明顺序、内置类型与错误模式、collect 两种类型写法及运行回归。
<!-- SECTION:FINAL_SUMMARY:END -->
