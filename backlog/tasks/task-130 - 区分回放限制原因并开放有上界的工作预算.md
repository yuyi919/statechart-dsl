---
id: TASK-130
title: 区分回放限制原因并开放有上界的工作预算
status: To Do
assignee: []
created_date: '2027-01-01T19:13:59Z'
labels:
  - runtime
  - replay
  - mcp
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/10
  - https://github.com/yuyi919/stateclause/issues/11
  - packages/statechart-compiler/src/runtime/machine/replay/limits.ts
  - packages/statechart-compiler/src/runtime/machine/replay/fixture.ts
  - packages/statechart-compiler/src/runtime/machine/replay/request.ts
documentation:
  - docs/MCP.md
priority: high
type: feature
ordinal: 136000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
同样的 120 个事件，first 条件臂从 1 增至 41 后，第 61 步耗尽表达式预算。提高 maxSteps 无效。宿主无法根据 step-limit 判断应当缩短输入、缩小批次还是处理模型循环。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 分别触发源码长度、命令数、定时器回调、机器执行和表达式计数限制，能从结构化字段读出类别、用量、上限和适用的出错步骤。保留已有错误分类及此前成功的轨迹。
- [ ] #2 可为机器执行与表达式求值显式设置受限预算。默认保护与 maxSteps 的旧语义保留，非法值可诊断，调整一项不放宽其余限制。
- [ ] #3 复现 41 臂样例，调高对应预算后完整通过。进程内、browser 与 MCP 结果一致，回放资源耗尽不能被策略自身吞掉。
<!-- AC:END -->
