---
id: TASK-21.3
title: 验证 Checkout 双目标轨迹和取消清理
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:35Z'
updated_date: '2026-12-22T07:56:31Z'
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
ordinal: 35000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
在真实 Actor 上检验相同输入和异常路径。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 成功和拒绝分流符合手写预期，规则每次决策仅求值一次，子机输出正确且后台 Action 不阻塞
- [x] #2 业务失败保留 Cause，Defect 与中断不冒充业务失败，父取消后资源释放一次且无迟到完成
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 用两套生成策略和 Pure / Effect 实际 Actor 对照手写轨迹，核对规则、父子审计、网关及输出。
2. 注入业务拒绝、未知异常、缺陷和中断，检查原始原因。用可控 Promise 卡住支付和后台审计，在父取消后检查释放次数与迟到结果。
3. 隔离冻结安装、生成、tsc 编译并运行 Node 测试，核对根 vp check。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
在 experiments/xstate-v6 内 pnpm install --offline --frozen-lockfile、pnpm run generate、pnpm exec tsc -p traces、node --test traces/dist/traces/checkout.test.js 均通过。根 pnpm exec vp check experiments/xstate-v6/traces 通过。基线 13ce72b 的根全量 vp check 对 tests/{pure,effect}.ts 报 28 项错误、ir.test.ts 报 3 项警告，交 TASK-21 处理隔离与复验。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
两种策略各 5 条 Pure 和 6 条 Effect 真实轨迹，22/22 通过。断言规则单次求值、父子同名审计隔离、子机终态及输出。Effect.never 审计不阻塞完成。业务失败、同形缺陷和自中断均保留原 Cause 身份且分流正确。支付开始后父取消，AbortSignal / Effect 终结器各释放一次，手动兑现迟到 Promise 后仅观察到 Cancelled 完成。
<!-- SECTION:FINAL_SUMMARY:END -->
