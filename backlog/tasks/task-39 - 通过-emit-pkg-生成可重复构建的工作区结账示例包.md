---
id: TASK-39
title: 通过 emit-pkg 生成可重复构建的工作区结账示例包
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T09:36:08Z'
updated_date: '2026-12-22T09:43:23Z'
labels:
  - xstate-v6
  - examples
dependencies:
  - TASK-31
priority: high
type: feature
ordinal: 55000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
源码和包分离，Web 通过 workspace 依赖消费真实包的 dist。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 examples 下 DSL 源码与 npm-example 输出分离，演示输入输出、补丁、状态参数与 where、choice 和主备子机，包中无宿主实现
- [x] #2 保留 emit-pkg 的哈希校验、生成清单与默认脚本，apps/web 用 workspace:* 只消费 dist
- [x] #3 根构建、验证和开发准备按编译器、刷新、包构建、Web 顺序，覆盖无缓存、重复生成及文件漂移
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
以同目录两台机器建立示例，生成不可手改的工作区子包。检查任务图、缓存、干净构建和重复生成漂移，再做独立复审。
<!-- SECTION:PLAN:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
examples/checkout 的两份 .sc 通过公开 CLI 刷新 examples/npm-example。默认 tsc --noEmit && vp pack 生成出口，宿主留在 Web。根构建与 dev 任务图确保编译器、刷新、构建、Web 有序执行。pnpm 仅豁免固定的 xstate@6.0.0-beta.14 发布时间限制。独立冷验证通过 16 项任务、352 项测试。热缓存仍校验哈希，手改生成文件会报错且保留内容，阈值变动触发 Web 失效，恢复后 JS 与声明哈希一致。工作区重复生成和 CI 漂移检查覆盖包，Web 的公开入口解析至 dist/index.mjs。Linux 实测，Windows 由 CI 验证。
<!-- SECTION:FINAL_SUMMARY:END -->
