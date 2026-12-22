---
id: TASK-20
title: 统一 StateClause 包名、产品标识与使用文档
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T05:53:22Z'
updated_date: '2026-12-22T05:55:42Z'
labels: []
dependencies: []
ordinal: 34000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
为仓库改名准备工作区。沿用 TASK-9 的术语和架构，保留 .sc、原 CLI 和协议兼容性。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 工作区依赖、导入、打包、制品消费与锁文件均使用 @stateclause 范围
- [x] #2 当前指南、示例、工具提示与项目名称一致，保留历史任务
- [x] #3 冻结安装、完整验证及生成文件漂移检查通过
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
改名并同步使用方，更新文档、看板名与草稿引用，通过 pnpm 重建锁文件和编译产物，验证全量测试、隔离消费、README 命令和生成稳定性。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
基于 1523f70。pnpm install --frozen-lockfile、pnpm run verify 和无缓存 verify:workspace 均通过，126 项测试及隔离制品与生产冒烟通过。README 六条 CLI 示例、离线 Eval 5/5、node scripts/check-generated.mjs 通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
根工作区、两项应用和四个库统一使用 @stateclause，编译器公开入口为 @stateclause/compiler 和 /browser。同步生成器、Playground、文档、工具文案与现有草稿，保留 .sc、CLI、协议标识、历史任务及仓库地址。
<!-- SECTION:FINAL_SUMMARY:END -->
