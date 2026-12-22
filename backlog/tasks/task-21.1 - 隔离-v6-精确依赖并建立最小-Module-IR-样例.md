---
id: TASK-21.1
title: 隔离 v6 精确依赖并建立最小 Module IR 样例
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:35Z'
updated_date: '2026-12-22T07:49:59Z'
labels:
  - xstate-v6
  - phase-0
dependencies: []
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
parent_task_id: TASK-21
priority: high
type: spike
ordinal: 33000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
以 c2e88da 为对照，提供离线可重复的 Checkout 模型。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 隔离锁定 xstate 6.0.0-beta.14、@xstate/effect 1.0.0-beta.6、effect 4.2.1，记录安装与执行命令，工作区 v5 不变
- [x] #2 样例覆盖父子输入输出、共享 ADT、同名动作、支付契约、一个服务及带动作 match，不修改 Grammar
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 按 ADR 0005 在 experiments/xstate-v6 独立锁定实验依赖，不改根工作区。
2. 手写 Checkout、PaymentFlow 的最小 Module IR，检查共享类型、操作契约、事件路由及父子绑定。
3. 记录并复跑冻结安装、离线重装、类型与样例检查，核对 v5 与 Grammar 未变。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Node 26.15.0、pnpm 12.29.0，实验目录 pnpm install --frozen-lockfile 通过。空目录复制清单与锁后 pnpm install --offline --frozen-lockfile 复用 7 个包，下载 0。pnpm run check:ir 两处类型检查及 3 项测试通过。去掉 xstate@6.0.0-beta.14 的单版本发布时长例外会触发 ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION，例外仅作用于实验。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
experiments/xstate-v6 独立锁定指定依赖并记录复现命令，手写 IR 覆盖共享输入与结果、支付契约、按别名调用和带审计动作的 match。冻结及缓存离线安装验证通过。根工作区 v5、Grammar 均无改动。此步骤只验证模型，真实 Actor 与制品另验。
<!-- SECTION:FINAL_SUMMARY:END -->
