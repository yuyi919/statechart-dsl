---
id: TASK-12
title: 用 XState 模拟时钟验证状态机事件轨迹
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T03:08:07Z'
updated_date: '2026-12-22T04:17:11Z'
labels:
  - xstate
  - testing
dependencies: []
references:
  - packages/statechart-compiler/evals
priority: high
ordinal: 26000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
补足 TASK-4.7 静态结构检查无法证明的运行行为。以受控合成样例构建可复用事件、时间推进与断言接口，供 Eval 和 MCP 消费。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 DoorLock 在 UNLOCK 后 29999ms 保持 unlocked，再推进 1ms 回到 locked，提前 LOCK 后旧定时器不干扰下一轮
- [x] #2 错误转移、守卫或动作顺序会给出首个偏离步骤、预期和实际轨迹，外部 actor 可替身且离线可重跑
- [x] #3 浏览器保持零 eval，不执行用户提供的任意脚本
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
复用测试专属的受控生成模块加载器，运行 Eval 内 DoorLock 参考样例及含守卫、动作、invoke 的固定样例。用 XState SimulatedClock 实现可复用的事件和时间步骤、首差异断言，测试边界、旧定时器取消、离线 actor 替身和顺序反例。运行定向测试及 pnpm run verify。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
pnpm exec vp test simulate browser-runtime 6 项通过。DoorLock 重放两次一致，29999+1 ms 回锁，提前 10 秒处 LOCK 再解锁后越过旧期限仍 unlocked，新期限到达后 locked。三种错误预期都在步骤 2 返回预期、实际和截至该步的轨迹。Gate 用 fromCallback 替代外部调用并核对清理。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
新增 evals/simulate.ts，接收可信机器和数据步骤，用模拟时钟及同步替身离线断言。生成 TS 加载仅在 Node 测试使用仓内固定样例，未接入用户输入、模型候选、浏览器或 MCP。pnpm run verify 通过 96 项测试、静态检查与隔离和生产冒烟。
<!-- SECTION:FINAL_SUMMARY:END -->
