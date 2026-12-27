---
id: TASK-99
title: 接入 Changesets 并区分编译器与私有扩展的版本和变更日志
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T06:32:29Z'
updated_date: '2026-12-27T06:35:42Z'
labels:
  - release
dependencies: []
references:
  - package.json
  - pnpm-workspace.yaml
  - apps/vscode/package.json
  - packages/statechart-compiler/package.json
priority: medium
type: chore
ordinal: 101000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
编译器准备首次公开发包，扩展仍按 VSIX 分发。用 Changesets 区分 npm 发布与私有扩展版本记录，避免工作区其他包参与版本计划或漏发目录协议。仅准备流程，不实际发包。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Changesets 以 master 为基线，public 为默认访问权限，只管理 @stateclause/compiler 和私有 stateclause 扩展的版本与日志，排除内部库、应用和示例。
- [x] #2 提供根 changeset、version-packages、release 等脚本，实际打包与发布限定为 pnpm 的编译器目标，日常验证不推包。
- [x] #3 在隔离副本实测 changeset 版本计划、日志及私有包边界，记录 PR、发版与 VSIX 协作流程。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 安装并初始化 @changesets/cli，核对工作区包名和依赖，将内部包按名称显式排除，扩展仅参与版本与日志。
2. 提供 changeset、version-packages 和仅由 pnpm 处理编译器的发布脚本，记录日常 PR 与发版步骤。发布前的完整 tarball 检查和 VSIX 手动触发说明由后续各自任务补齐。
3. 在临时 Git 副本生成并消费测试 changeset，验证扩展与编译器可以独立或同时提升版本、日志对应且忽略项不变，原工作区不升版、不发布。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
按仓库 14 个子包列出 12 个 ignore，配置 privatePackages.version=true、tag=false，根仅通过 pnpm 指向 packages/statechart-compiler 发布。测试锁定清单与 ignore 范围。
隔离 Git 副本冻结安装后执行三次 changeset status 与 version-packages。编译器 patch 带动私有扩展 0.1.3→0.1.4，扩展独立 patch 只到 0.1.5，双包 patch 分别到 0.3.2、0.1.6。核对生成的日志、被消费的记录及内部包无变动，未生成 git tag。仓内两个版本均未改动。工作区和文档漂移 11 项通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
已接入 Changesets 3.2.0 和贡献指南，编译器与扩展分别记日志，扩展随打包依赖变化自动 patch，保持私有。真实发布须在 master 上另行授权。后续 npm 准备和 VSIX 流水线分别补齐制品校验与操作说明。
<!-- SECTION:FINAL_SUMMARY:END -->
