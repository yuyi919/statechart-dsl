---
id: TASK-107
title: 让 install-skill 提供可执行的项目本地校验命令
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T15:07:23Z'
updated_date: '2026-12-27T15:12:59Z'
labels:
  - cli
  - skill
dependencies: []
references:
  - TASK-105
  - scripts/check-pack.mjs
priority: medium
type: bug
ordinal: 109000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
只在项目安装编译器时，普通 shell 不会自动解析裸 statechart-cli。离线盲测也显示，安装带依赖的编译器与复制随包指南两个步骤需要区分。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 首次与重复安装都明确使用时机，并给出不依赖全局安装的校验命令，项目本地真实执行通过。
- [x] #2 随包指南与提示一致，说明已有 CLI 后可离线复制 Skill，保留原安装冲突保护。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 在隔离包冒烟中断言首次和重复安装的本地命令提示。
2. 对齐 CLI、Skill 命令约定和安装文档，说明离线依赖边界。
3. 用无全局 CLI 的临时项目从真实 tarball 安装并照提示校验，复核全量检查和 Changesets。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
原隔离包在本地 CLI 提示断言处失败。修正后通过 build:packages、check:pack、66 项专项检查和 verify（34/34，1236 项测试）。打包预检验证 153 个文件，无 workspace 或 catalog 协议泄漏。在无全局 CLI 的新目录中只预置 17 项运行依赖，断网从完整 tarball 安装。两个命令名首次与重复提示一致，照提示运行 pnpm exec stateclause check light.sc 得 0 错误。原内容冲突保护通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
安装提示及随包示例使用项目本地 CLI。说明依赖缓存与离线安装 Skill 的边界。Changesets 状态预览为编译器 0.4.0、扩展 0.1.4，未发版。
<!-- SECTION:FINAL_SUMMARY:END -->
