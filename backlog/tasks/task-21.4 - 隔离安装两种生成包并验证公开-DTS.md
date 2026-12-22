---
id: TASK-21.4
title: 隔离安装两种生成包并验证公开 DTS
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:36Z'
updated_date: '2026-12-22T07:56:50Z'
labels:
  - xstate-v6
  - phase-0
dependencies:
  - TASK-21.2
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
parent_task_id: TASK-21
priority: high
type: spike
ordinal: 36000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
在无工作区依赖提升的消费者中比较两种原型，按 ADR 0002 生成清单。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 根入口仅安装 XState 可运行，rules 无需 Effect，两者 JS 和 DTS 不含宿主服务或 Effect，外部无法使用占位机器
- [x] #2 effect 子路径正例及缺服务、缺槽位负例通过已安装声明重跑，记录产物体积与调试差异
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 对两套生成源码使用同一份 Vite+ pack 配置，核对 unbundle、自动清单和 pnpm tarball。2. 仓库外分别安装纯目标与含宿主的 Effect 目标，检查入口封装、服务隔离、运行结果和实装声明。3. 复用 21.2 的正负例，严格检查类型，记录 JS、DTS、压缩体积与 PAY 栈帧，复核差异。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Linux，Node 26.15.0、pnpm 12.29.0、Vite+ 1.10.0、TypeScript 7.1.2。根目录和 experiments/xstate-v6 各执行 pnpm install --frozen-lockfile 后，在实验目录运行 pnpm run generate && node pack/smoke.mjs。实测 CI=true pnpm exec node pack/smoke.mjs --offline 通过，离线须已有 store 与版本元数据。临时消费者独立建锁，未改仓库清单或锁。根目录 pnpm exec vp check experiments/xstate-v6/pack 通过。

四个安装目录分别运行 PAY 得到 Paid。纯目标仅安装 XState 与 tarball，校验公开值、封装、无服务依赖及根入口、规则和内部文件的 JS/DTS。Effect 目标确认服务值同一，安装后严格 NodeNext 编译复用 pure 12 个、effect 13 个负例及正例，无 paths 或 skipLibCheck。共享方案 JS/DTS/tgz 分别为 5572/12877/3197 字节，两个 PAY 栈均在 config.mjs:54；双 emit 为 7072/12801/3096 字节，纯与 Effect 分别位于 index.mjs:94、effect.mjs:109。共享减少展开后的 JS，双 emit 的压缩包略小。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
两种生成方案通过真实 tarball 隔离安装、运行与声明验证。共享配置使两个目标共用断点，双 emit 可直接在对应入口调试。仅验证 Linux 和当前锁定版本，预发布依赖升级须复测。
<!-- SECTION:FINAL_SUMMARY:END -->
