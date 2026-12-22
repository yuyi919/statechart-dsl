---
id: TASK-12
title: 用 XState 模拟时钟验证状态机事件轨迹
status: To Do
assignee: []
created_date: '2026-12-22T03:08:07Z'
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
- [ ] #1 DoorLock 在 UNLOCK 后 29999ms 保持 unlocked，再推进 1ms 回到 locked，提前 LOCK 后旧定时器不干扰下一轮
- [ ] #2 错误转移、守卫或动作顺序会给出首个偏离步骤、预期和实际轨迹，外部 actor 可替身且离线可重跑
- [ ] #3 浏览器保持零 eval，不执行用户提供的任意脚本
<!-- AC:END -->
