---
id: DRAFT-34
title: 降低 numeric-live 的多次 CLI 启动对并发验收耗时的敏感性
status: Draft
assignee: []
created_date: '2026-12-30T11:41:33Z'
updated_date: '2026-12-31T11:16:07Z'
labels:
  - tests
  - dx
dependencies: []
priority: low
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
### 复现与影响

[数值求值的 CLI 对照用例](../../packages/statechart-compiler/tests/numeric-live.test.ts)在一次测试中串行启动三个 CLI 子进程，逐个对比浏览器求值、短路与除零诊断。每个进程的保护上限是 10 秒，整项测试沿用 Vitest 的 5 秒上限。并发负载较高时可能因耗时而失去有效验收信号。

- TASK-102 已记录一次双进程超时。独跑此文件 10/10，原用例 3.64 秒，串行全量通过。
- TASK-120 的 f8c5bc2 在四核容器以 `VP_RUN_CONCURRENCY_LIMIT=1 VITEST_MAX_WORKERS=2 pnpm run verify` 仅此项报 TestTimeoutError，实耗 11.25 秒。单独复跑 10/10，该项 4.35 秒。[同一提交 Ubuntu 与 Windows](https://github.com/yuyi919/stateclause/actions/runs/52738991127) 均通过。

### 已验证绕法与待裁定

本地资源受限时用 `VP_RUN_CONCURRENCY_LIMIT=1 VITEST_MAX_WORKERS=1 pnpm run verify`。TASK-120 未调整任何超时，139 个文件的 1710 项测试及整个工作区均通过。串行耗时更长，对单次启动很慢的环境仍无保证。

优先评估按三种输入参数化拆分，让每次 CLI 与浏览器对照独立计时，保留 stdout 纯 JSON、状态码和异常位置断言。也可评估只按真实子进程开销设置本用例预算。先在受限并发与双平台下比较稳定性，保留全局超时门槛。
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
TASK-121 在四核容器的默认并发 `pnpm run verify` 中复现同一项 TestTimeoutError（5237 ms，限时 5000 ms）。文件单跑 10/10，其中原用例 2840 ms。未放宽超时，`VP_RUN_CONCURRENCY_LIMIT=1 VITEST_MAX_WORKERS=1 pnpm run verify` 首轮 37/37 任务、142 个文件 1737 项通过。资源受限时串行绕法仍有效，保留拆分三组输入或单独设置预算的待裁定项。
<!-- SECTION:NOTES:END -->
