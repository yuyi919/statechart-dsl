---
id: TASK-109
title: 用 GitHub Actions 手动发布已验收的编译器 Beta
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T15:58:02Z'
updated_date: '2026-12-27T16:09:41Z'
labels:
  - release
  - npm
  - ci
dependencies: []
references:
  - TASK-99
  - TASK-100
documentation:
  - docs/release.md
priority: medium
type: feature
ordinal: 111000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
首发 0.4.0-beta.0 已在 npm。后续从 master 手动触发 publish.yml，经 Trusted Publishing 直接发布，无需第二次人工审批。正式发布沿用现有流程，交付只演练、不上传。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 从待发布的编译器 Changesets 和 npm 公开版本计算 beta.N，保留 Changesets、扩展版本及工作树。无计划、版本冲突或元数据异常时停止。
- [x] #2 提供本地 Beta 打包与预演命令，构建后验证并保留同一份 tarball，记录版本、提交与完整性摘要。
- [x] #3 仅指定仓库 master 手动触发、串行、先全量验证，再由隔离的 OIDC 作业直接发布已校验归档到 beta，无长效令牌、无暂存审批、无额外 dist-tag 操作。
- [x] #4 发布后核对公网的版本、标签和制品完整性并实际安装验证，提供操作文档、失败处置和自动回归。交付用 dry-run 和已公开的包验证，不发新版本。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 用 Changesets 的编译器目标和 npm 官方元数据计算下一编号，覆盖冲突、陈旧计划和无改动等边界。
2. 复用 pnpm pack 与隔离安装，在临时目录准备 Beta 版本，审计、测试并保留同一归档，提供本地打包与仅预演命令。
3. 在 publish.yml 配置仅 master 手动运行、串行验证、制品摘要、隔离 OIDC 直接发布和公网安装检查，禁止自动重发。
4. 同步发布文档。用专项用例、actionlint、真实 beta.0 安装、候选包 dry-run、全量 verify 与生成物检查验收。仅推送分支，实际发布留给合并后的手动操作。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Changesets 完整计划返回 0.4.0，npm 历史含 0.0.0-stage 和 0.4.0-beta.0。pnpm run beta:dry-run 得到 0.4.0-beta.1（153 项，~241 kB），核对 SHA-512、gitHead、安装说明以及 CLI、Node、浏览器、LSP、MCP，不消费 Changesets。原 0.3.0 制品检查仍通过。

从 YAML 提取实际命令演练，阻断非 Beta、摘要不符、制品提交不符和 master 变化。模拟匹配的 master 时仅执行 npm publish --dry-run，确认 public 和 beta。用 npm 已公开的 0.4.0-beta.0 跑通安装作业，验证标签、lockfile 完整性、CLI 版本与 API。actionlint 1.7.9、pnpm install --frozen-lockfile、build:packages、verify（119 文件、1240 项，34/34 任务）和 check-generated 通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
新增手动 publish.yml 和本地 beta:pack、beta:dry-run。构建、直接发布和公网安装分离，只有上传作业可用 OIDC。保留正式发版流程。未执行真实发布，npm Trusted Publisher 授权需在合入 master 后首次手动发布时验证。
<!-- SECTION:FINAL_SUMMARY:END -->
