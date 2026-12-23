---
id: DRAFT-7
title: 长期观察并逐步收敛 DSL 保留字，跟踪 type 与 facts 的冲突
status: Draft
assignee: []
created_date: '2026-12-23T07:30:10Z'
labels:
  - dsl
  - grammar
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
来源与目标

延续 TASK-56、TASK-57 和 docs/adr/0008-reserved-names.md。以 feat/editor-and-emitter 的 a61ef65 为实验基线。先开放 `strategy`、`first`、`collect`、`sum`、`max`。持续记录实际模型中希望用作名称的保留字、出现的位置、现有绕法及其代价，按证据逐步缩小全局保留范围。内建类型声明保护仍独立生效。此项保留为长期观察草稿。

后续候选

`after`、`match`、`actions` 可优先观察。独立八词试验的 128 个名称用例、96 个转移边界和 630 个编译器测试通过，21 个现有 .sc 模型的语法树和诊断无变化。本轮只纳入五个策略词，后续按真实命名需求决定放开的词和位置。

为什么暂时保留 type

`event.type` 是公开事件、内部事件和对外通知的判别标签。在允许 `type` 充当任意标识符的试验中，`events { GO(type: number) }` 会把标签和载荷交叉成 `{ type: "GO" } & { type: number }`。`emitted { Paid(type: number) }` 配合 `emit Paid(3)` 则生成 `enqueue.emit({ type: "Paid", ["type"]: 3 })`，TypeScript 报 TS1117，执行时后写的值还会覆盖事件名。`internalEvents` 与 `raise` 同样受影响。定位 packages/statechart-compiler/src/v6/emit.ts 和 tests/event-protocol.test.ts。

当前可用 `Paid(kind: number)`，保留 `event.type` 读取标签，已验证通过。待评估是否仅允许记录、上下文等非事件字段使用 `type`，或在三类事件参数声明上统一诊断，确保生成结果只含一个标签。

为什么暂时保留 facts

`facts` 是派生事实的路径根。放开同名类型的试验中，`data facts { Ready } machine M { ruleset check -> facts { _ => facts.Ready } }` 被解释为读取事实，校验报未知事实。再加入 `facts { Ready = 9 }` 时，读取的数字与声明返回的枚举类型不匹配。依赖提取、浏览器求值与代码生成都使用此根，见 packages/statechart-compiler/src/language/facts-utils.ts、src/runtime/live-rules.ts 与 src/v6/types.ts。

当前把类型改为 `data Status { Ready }` 并同步使用 `Status.Ready`，已验证返回对应变体。待评估能否先开放 `ctx.facts` 等有明确接收者的字段，保留裸 `facts.*` 的事实含义，避免同名类型和构造器抢占路径。

复查方法

每次提议附最小模型、实际影响和临时写法。对照首项与后续动作、路径头尾、策略子句、构造与匹配、跨文件引用和错误恢复。核对已有模型的语法树、引用目标与诊断，以及浏览器、v5/v6 生成代码和 TypeScript 消费结果。只改 Identifier 会遗漏后续动作，PathSegment 保留重复分支会触发歧义警告。确认兼容后再更新 ADR 清单与语法手册。
<!-- SECTION:DESCRIPTION:END -->
