---
id: TASK-136
title: 在回放中按实际调用顺序提供宿主守卫结果
status: To Do
assignee: []
created_date: '2027-01-01T19:14:40Z'
labels:
  - runtime
  - replay
  - mcp
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/10
  - TASK-135
  - packages/statechart-compiler/src/runtime/machine/replay/request.ts
  - packages/statechart-compiler/src/runtime/machine/replay/fixture.ts
documentation:
  - docs/MCP.md
priority: high
type: feature
ordinal: 142000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
无默认体的守卫目前整局恒定。#10 的 G 模型中，Yes 到 No 仍要求 allowed 为真。验收采用真实 Actor 轨迹，纠正原报告的预期。与调用结果回放共享请求协议，合入前交叉验证 schema 和轨迹。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 保留布尔常量与默认体。动态输入按实际调用消费，初始调用、同一步多次调用、短路和未调用的守卫均可确定性复现。
- [ ] #2 以 G 对照真实 Actor。false→false 得到 Idle→No→No，true→false 得到 Idle→Yes→Yes，false→true 得到 Idle→No→Yes。
- [ ] #3 结果缺失、耗尽、多余或未知守卫有可定位的处理规则，不能静默回退。simulate、test 和 MCP 对相同 JSON 给出一致轨迹。
<!-- AC:END -->
