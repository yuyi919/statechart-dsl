---
id: TASK-8
title: 验证 Web 构建缓存并补齐核心包制品验收
status: Done
assignee: []
created_date: '2026-12-22T02:56:52Z'
updated_date: '2026-12-22T04:22:18Z'
labels:
  - ci
  - build
dependencies: []
priority: high
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
背景与复现

在受限 Linux 环境用 Node 26.15.0、pnpm 12.29.0 冻结安装。pnpm run verify 在 Web 构建的 seccomp_unotify 初始化处中止。master 用 pnpm exec vp run --no-cache verify:workspace 可通过 14/14。临时副本仅关闭 apps/web 的 build:unit 缓存也可通过，其余缓存仍可命中。另在隔离副本移走 reasoner 的 dist/index.mjs 和编译器的 dist/browser.mjs，pnpm run test:packages 仍成功。

待验证方案

- 比较关闭 Web 自动追踪和显式输入两种方案。验证冷启动、重复执行、变更 .sc 及生成器后的失效行为，保留可靠的 Langium 缓存。
- 扩展 scripts/smoke-packages.mjs，在无源码的消费者中验证 reasoner 查询、编译器生成、浏览器打包与求值、声明消费、CLI 和 LSP/MCP 握手。逐个移走入口应使对应检查失败。
- 限制浏览器入口对 Node 内置模块的传递依赖。CI 检查 packages 和 apps/web/src/generated 的漂移，包括新增文件。核对 Windows 与 Linux 结果。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 受限 Linux 下 Web 冷构建、热构建及输入变更均得到正确产物，Langium 缓存可复用
- [x] #2 隔离消费者能发现两个核心包入口缺失与浏览器依赖越界，CI 能发现生成文件漂移
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
复核 8.1 证据，按 8.2、8.3 补齐隔离制品与 CI 漂移验证，汇总双平台结果。

复查制品中 full-manual 错返 Prompt 的问题；隔离 stdio 对比两种指南原文，分别移除资源并断言显式错误；验证 pack、watch、verify 和生成漂移。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
由 DRAFT-6 转入。TASK-5、TASK-7 已验证基线，本项专查缓存和制品漏检，TASK-6 已知失败单独报告。

复核 8.1 冷热缓存和输入变更记录，原始 seccomp 报错未重现。Linux pnpm run verify 与生成漂移检查通过，待 8.3 Windows 验证后验收第二项。

制品回归 cbda47f：隔离 stdio 新断言先复现 full-manual 错返 Prompt，修复后两种格式与各自原文逐字一致，分别移走文件仅对应请求返回 isError。Linux verify 14/14（107 项测试），watch:workspace 修改与还原手册均重建并逐字匹配，生成漂移检查通过。本轮 Windows 待 CI。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
制品隔离、传递依赖与漂移检查通过。b31520b 的 GitHub Actions Ubuntu 和 Windows 均成功，包含两目录新增、修改、删除对照。https://github.com/yuyi919/statechart-dsl/actions/runs/50969894972

编译器 pack 监听并输出手册，MCP 缺失资源时显式报错，双指南隔离验收通过。
<!-- SECTION:FINAL_SUMMARY:END -->
