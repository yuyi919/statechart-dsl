---
id: TASK-129.4
title: 验证 AOT 独立分发的 npm 与 pnpm 使用步骤
status: Done
assignee:
  - '@codex'
created_date: '2027-01-01T19:13:28Z'
updated_date: '2027-01-01T21:13:42Z'
labels:
  - dx
  - packaging
  - docs
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/11
  - packages/statechart-compiler/src/cli/package-layout.ts
documentation:
  - docs/EMIT-PKG.md
  - docs/discussions/handoffs/TASK-129.4/development.md
  - docs/discussions/handoffs/TASK-129.4/review.md
  - docs/discussions/handoffs/TASK-129.4/final.md
parent_task_id: TASK-129
priority: medium
type: docs
ordinal: 134000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
负责 EMIT-PKG 中的分发示例。下游需要脱离本仓 workspace 验证产物，避免依赖仓内提升的依赖或隐藏脚本。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 从同一份最小模块生成独立包，分别在 npm 与 pnpm 的干净消费目录完成安装、类型检查和 Actor 运行。
- [x] #2 给出可复现的版本、命令、入口及必要运行时依赖，指出宿主绑定与生成物归属，无须对外发布。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
核对默认 emit-pkg 的生成清单与公开入口，在仓外用最小 .sc 模块生成、构建并打包一次。向两个干净宿主分别用 npm 和 pnpm 安装同一归档，执行严格类型检查和 Actor 断言，并核对缺少宿主绑定的反例。将实测版本、完整命令及生成物边界写进 EMIT-PKG 并复跑文档原文。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
已在仓外复跑 EMIT-PKG 新示例原文。npm 11.19.1 与 pnpm 12.29.0 各自安装同一归档，TypeScript 7.1.2 严格检查通过，均输出 Open done Ada。缺失 actions 与意外返回数组长度的反例均被拦截。JS 和声明逐字节核对一致。文档与打包专项 24/24，定向 vp check 通过，未发布。开发记录已备，待独立审查。

独立终审 31cfd03 核准 AC 1–2。开发、初审和隔离终审各自的复现记录见 docs/discussions/handoffs/TASK-129.4/。经独立交付、撤回和二轮复核，6e7ea5a 整仓测试 1935/1935，类型、构建、独立打包、Web 与生成物校验通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
TASK-129.4 已按开发交接、独立初审、隔离终审三阶段核验。验收与边界见 docs/discussions/handoffs/TASK-129.4/final.md（31cfd03）。经独立交付、撤回和二轮复核，6e7ea5a 整仓测试 1935/1935，类型、构建、独立打包、Web 与生成物校验通过。
<!-- SECTION:FINAL_SUMMARY:END -->
