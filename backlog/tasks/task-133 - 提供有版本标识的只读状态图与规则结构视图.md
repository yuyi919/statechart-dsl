---
id: TASK-133
title: 提供有版本标识的只读状态图与规则结构视图
status: To Do
assignee: []
created_date: '2027-01-01T19:14:01Z'
labels:
  - compiler
  - ir
  - api
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/10
  - https://github.com/yuyi919/stateclause/issues/11
  - packages/statechart-compiler/src/ir/model.ts
  - packages/statechart-compiler/src/ir/lower.ts
  - packages/statechart-compiler/src/runtime/agent-tools.ts
  - packages/statechart-compiler/src/browser.ts
documentation:
  - docs/XSTATE-COVERAGE.md
priority: high
type: feature
ordinal: 139000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
根入口可从 Langium 模型构建 IR。下游仍需依赖具体 AST 节点才能分析带上下文的守卫、match 与区间分支。需要在 Node 和浏览器直接从源码取得稳定视图，保留现有纯数据投影语义。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 公开入口返回可序列化的版本化结果，能定位初态、状态路径、触发源、守卫、目标、动作与规则条件，保留分支顺序、兜底及源码位置。
- [ ] #2 带 context、guard、match 的模型即使 dataOnly 为 false 也能分析。无法表示的部分和无效源码有明确诊断，避免漏边被当成无边。
- [ ] #3 用下游式例子识别失败计数区间中的单点例外。调用方无须读取 $type、深导入或执行宿主回调，业务区间判定留在消费方。
<!-- AC:END -->
