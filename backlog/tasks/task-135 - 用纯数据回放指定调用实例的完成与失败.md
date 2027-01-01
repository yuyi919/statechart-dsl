---
id: TASK-135
title: 用纯数据回放指定调用实例的完成与失败
status: To Do
assignee: []
created_date: '2027-01-01T19:14:39Z'
labels:
  - runtime
  - replay
  - mcp
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/10
  - https://github.com/yuyi919/stateclause/issues/10#issuecomment-8288494299
  - TASK-128
  - packages/statechart-compiler/src/runtime/machine/replay/fixture.ts
  - packages/statechart-compiler/src/runtime/machine/replay/trace.ts
  - examples/models/patrol-bot/patrol-bot.sc
documentation:
  - docs/MCP.md
priority: high
type: feature
ordinal: 141000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
当前 actors 只能 pending。宿主无法通过 JSON 验证 onDone、onError 或完成值匹配。相同槽位可并行调用，退出重入时 XState 还能复用调用 ID。原生 childDone 仅覆盖成功，不能单独解决迟到结果。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 同一模型仅用 JSON 步骤驱动 onDone、onError 与完成值 match，核对状态、结果及 start / stop 顺序，不要求发送内部生命周期事件。
- [ ] #2 并行同槽位、取消重入、过期或重复结果与非法输出有确定的实例归属和步骤诊断。不得把旧结果交给新实例。
- [ ] #3 模拟与断言共用协议，MCP 和进程内轨迹与真实 Actor 对照。保留 pending、公共事件校验和预算，不执行外部任务。
<!-- AC:END -->
