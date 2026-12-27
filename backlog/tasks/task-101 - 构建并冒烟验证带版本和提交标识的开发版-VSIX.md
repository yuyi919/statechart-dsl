---
id: TASK-101
title: 构建并冒烟验证带版本和提交标识的开发版 VSIX
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T06:45:36Z'
updated_date: '2026-12-27T06:50:11Z'
labels:
  - release
  - vscode
  - ci
dependencies: []
references:
  - TASK-99
  - apps/vscode/package.json
  - scripts/smoke-vscode.mjs
documentation:
  - docs/VSCODE.md
  - docs/release.md
priority: medium
type: chore
ordinal: 103000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
维护者需要从 master 的编译器或扩展变更以及手动触发的 CI 获得可安装的未签名开发包。保持工作区版本、扩展 private 状态和现有桌面冒烟契约，不发布 Marketplace。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 扩展补齐仓库、MIT 与安装说明，删除缺失元数据豁免。vsce ls 清单仅含所需文件，实际制品无测试、源码、开发依赖或 source map。
- [x] #2 手动与 master 路径触发工作流，在上传前执行构建及桌面 VS Code 冒烟。开发包以扩展版本和短 SHA 命名，保留 14–30 天，不改写清单。
- [x] #3 本地验证工作流语法、打包、实际安装、重载及语言服务行为，补充触发、下载与本地复验流程。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 复核 vsce 文件选择、现有扩展构建与桌面探针。补扩展仓库、MIT 和精简使用入口，核验打包清单及根许可一致。
2. 共用本地与 CI 的开发包流程，构建后验证开发宿主，按扩展版本和当前提交短 SHA 打包，安装到隔离宿主做重载复验。保留默认本地 vsix 入口，不改写版本。
3. 新增手动及 master 路径触发、只读权限的工作流，成功后上传精确制品。校验语法，实测桌面宿主、文件清单与归档，补 Changeset 和文档。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
原清单只有 6 项，缺根许可，去掉跳过校验的参数前已确认新门禁失败。现有 `pnpm --dir apps/vscode run vsix` 生成普通包，新 `pnpm run vsix:dev <桌面程序>` 先构建并验开发宿主，再检查 vsce ls、许可一致性和包内文件，复验精确命名的制品。扩展维持 private，SHA 只在文件名中。vsce ls 为 7 项，ZIP 实测 9 项、443,767 字节，新增 MIT，未带源码、映射、测试或依赖目录。另在临时工作区升至 0.1.4 后确认包含变更日志，额外塞入 notes.md 则被门禁拒绝。

Linux x64、Xvfb、VS Code 1.151.1 / Node 24.22.3，开发宿主双根、隔离安装及窗口重载全部 passed，检查 28 个语义标记、两个快速修复、跨文件导航、改名、诊断及服务恢复。GITHUB_OUTPUT 路径和名称与实装文件一致。actionlint 1.7.9、定向 vp check 和工作区 / 文档漂移 11 项通过。工作流仅由 master 指定路径或手动触发，权限只读、保留 21 天。分支上仅复验本地流程，未触发远端制品上传。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
提供单命令开发版构建及桌面验收，保留普通 VSIX 打包。手动与 master 触发的工作流在验证通过后上传对应版本与短 SHA 的制品，不修改清单或发布至 Marketplace。
<!-- SECTION:FINAL_SUMMARY:END -->
