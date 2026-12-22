---
id: DRAFT-6
title: 验证 Web 构建缓存并补齐核心包制品验收
status: Draft
assignee: []
created_date: '2026-12-22T02:56:52Z'
labels: []
dependencies: []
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
