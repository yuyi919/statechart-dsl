---
id: TASK-40
title: 在 Web Playground 运行生成包的主备支付示例
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T09:36:23Z'
updated_date: '2026-12-22T09:45:09Z'
labels:
  - xstate-v6
  - examples
  - web
dependencies:
  - TASK-39
priority: high
type: feature
ordinal: 56000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
以公开入口消费工作区示例，交互呈现单一结账流程中的数据和控制流。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 页面展示静态 DSL 与可运行的主备结账示例，支持输入金额、审核、切换、收据、终态输出与重置
- [x] #2 验证生成包真实 Actor 的路由、原子赋值、状态输入和窄化、取消及输出，切换或重置不会串扰
- [x] #3 同步文档并在干净工作区验证打包、Web 和已有示例
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
先对齐 TASK-39 模型与宿主契约，用实际包出口驱动第六个示例。以可手动结束的模拟扣款验证主备取消和收据，保留现有五个示例。用交互回归、独立复审与浏览器实测验收。
<!-- SECTION:PLAN:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Web 第六例从 @stateclause/npm-example 的公开入口绑定主备子机。显示源码与双机 Mermaid、状态输入、收据和终态输出，支持审核、切换取消、手动完成模拟扣款和重置。5 项宿主测试验证真实 Actor 和迟到结果。独立复审修复双击误触和窄屏长日志。干净检出冻结安装，pnpm run verify 0/5 缓存、16/16 成功，46 个文件共 357 项通过。check-generated 和 smoke-emit-pkg 通过。Linux Chromium 在开发、生产构建实测新流程，复验原有五个示例，覆盖金额边界、拒绝、切换与重置。浏览器交互脚本仅用于本轮复验。
<!-- SECTION:FINAL_SUMMARY:END -->
