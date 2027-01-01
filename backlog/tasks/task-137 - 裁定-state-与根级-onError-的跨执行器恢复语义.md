---
id: TASK-137
title: 裁定 state 与根级 onError 的跨执行器恢复语义
status: To Do
assignee: []
created_date: '2027-01-01T19:14:41Z'
labels:
  - language
  - xstate-v6
  - effect
dependencies:
  - TASK-128
references:
  - https://github.com/yuyi919/stateclause/issues/10
  - https://github.com/yuyi919/stateclause/issues/10#issuecomment-8288494299
  - DRAFT-20
  - packages/statechart-compiler/src/runtime/machine/lower.ts
  - packages/statechart-compiler/src/v6/emit.ts
documentation:
  - docs/SEMANTICS.md
  - experiments/xstate-v6/probes/README.md
priority: high
type: spike
ordinal: 143000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
原生 createActor 能恢复部分同步求值失败，纯 transition 与 Effect 入口的行为不同。执行错误可能触发兄弟并行区。先评估是否能向 DSL 暴露统一契约，再决定语法范围。DRAFT-20 另跟踪 $finite 的同步异常分类。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 基于探针对比同步求值、排队动作、子任务拒绝、onDone 内抛错及并行区的来源归属，区分提交前后的快照和已产生的效果。
- [ ] #2 明确执行器有差异时的可支持范围、取消与资源回收、再次失败及预算保护。不得将宿主保护性限制转成可无限重试的业务事件。
- [ ] #3 记录短 ADR 或保留现状的依据、最小复现和复审条件。保留 invoke.onError 既有含义，未裁定前不改变 DSL 或强制补跑 exit。
<!-- AC:END -->
