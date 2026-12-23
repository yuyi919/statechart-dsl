---
id: TASK-50
title: 集中示例、整理文档并保留编译器发布语料
status: Done
assignee:
  - '@codex'
created_date: '2026-12-23T03:14:15Z'
updated_date: '2026-12-23T03:26:28Z'
labels: []
dependencies: []
ordinal: 66000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
按方案 A 迁移模型与生成包，清理 handoffs 和 TS7 临时文档，统一 docs 文件名。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 示例统一索引，Web 与生成包及编译器描述符引用有效。
- [x] #2 清理临时文档，大写文件名并修正链接。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
审查模块边界，迁移并更新构建、发布与测试，验证链接、包及工作区。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
master 快进至 7d3e2ba 后创建 chore/consolidate-examples。17 份示例集中到 models，最小子机因失败返回 null 及 MCP 单文本用途单独保留。只大写 docs 顶层文件名，更新子目录引用。验证冻结安装、构建、vp check、354 条本地链接、Chromium 8 个入口、隔离包与生产烟测、emit-pkg 安装和轨迹。首轮 660/664，4 个超时用例按原阈值复跑通过。编译器独立 tarball 安装后 15 份描述符模型覆盖率 100%。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
统一模型和生成包目录，增加示例索引与包内描述符，清理交接和 TS7 笔记，更新文档与自动化。Linux 验收，未验证 Windows。
<!-- SECTION:FINAL_SUMMARY:END -->
