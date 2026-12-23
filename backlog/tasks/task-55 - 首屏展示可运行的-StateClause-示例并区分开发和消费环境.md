---
id: TASK-55
title: 首屏展示可运行的 StateClause 示例并区分开发和消费环境
status: Done
assignee:
  - '@codex'
created_date: '2026-12-23T04:55:08Z'
updated_date: '2026-12-23T05:08:08Z'
labels: []
dependencies: []
ordinal: 69000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
简化 README，保留 v5 迁移说明和验证路径。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 首屏含可验证的 .sc 与 TS 调用，折叠 v5，区分仓库工具和产物运行条件。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
用生成代码运行 README 示例，折叠旧版脚本，区分开发与消费版本，以实测为准。独立审查与文档回归。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
首屏 15 行 DSL + 5 行 TS，实际生成执行 150→Review、100→Approved。真实安装 tarball 后 Node 22.22.0 复测，未推定最低版本。折叠脚本 v5、v6 均得到 red → green。独立 medium 审查后补充第三个应用与文档链接。

复审通过。整合新生成器后，重新构建打包并在工作区外安装示例，Node 22.22.0 再次输出 Review、Approved。README 回归随 685 项测试通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
首屏提供可运行订单示例，折叠 v5，区分工具链与产物实测范围，补全 VS Code 入口。未承诺其他 Node 版本。
<!-- SECTION:FINAL_SUMMARY:END -->
