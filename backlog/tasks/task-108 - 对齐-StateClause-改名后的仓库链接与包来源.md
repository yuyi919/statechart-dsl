---
id: TASK-108
title: 对齐 StateClause 改名后的仓库链接与包来源
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T15:58:02Z'
updated_date: '2026-12-27T15:59:23Z'
labels:
  - release
  - npm
  - vscode
dependencies: []
references:
  - TASK-100
priority: medium
type: chore
ordinal: 110000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
仓库已迁至 yuyi919/stateclause。npm Trusted Publishing 要求编译器 repository.url 与实际项目一致，扩展和安装说明也应直达新仓库。保留旧的包名、命令入口及历史 Backlog。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 编译器和扩展的包清单、安装说明及仓库文档使用新地址，保留包目录和入口，历史任务不重写。
- [x] #2 打包审计、工作区元数据和文档回归验证新来源，记录 Changeset。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 先用工作区元数据测试锁定编译器及扩展的新仓库来源，核对两个 README 和历史 ADR 的链接。
2. 同步新 URL、Changeset 与真实制品校验，保持命令、目录及版本不变。
3. 运行工作区、文档、打包与独立安装验证，回读任务后独立提交。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
新测试先复现旧 URL。不计历史 Backlog 的 5 份旧引用已迁移。工作区与文档测试 12 项、定向格式检查、pnpm run check:pack（153 项、240794 字节，CLI、Node、浏览器、LSP、MCP 独立安装）通过。Changesets 仍计划编译器 0.4.0 和扩展 0.1.4。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
更新仓库地址与两个分发包的来源，新增元数据回归、制品断言和补丁说明。不改入口、版本或已发布包。
<!-- SECTION:FINAL_SUMMARY:END -->
