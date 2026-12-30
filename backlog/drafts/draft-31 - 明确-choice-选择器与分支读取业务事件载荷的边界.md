---
id: DRAFT-31
title: 明确 choice 选择器与分支读取业务事件载荷的边界
status: Draft
assignee: []
created_date: '2026-12-30T06:11:54Z'
updated_date: '2026-12-30T06:14:24Z'
labels:
  - editor
  - semantics
  - events
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
### 复现与影响

TASK-103 合入前复核，基线 `5c04b7a`。`packages/statechart-compiler/src/language/transition-values.ts:112–136` 只对 choice 选择器实参放入业务事件的实际载荷，外层臂沿用仅含 `type` 的事件作用域。ADR 0022 对分支按实际可达触发检查的说明容易让人预期这里也能直接读公共字段。`src/v6/rules.ts:475–502` 还区分上下文路径选择器与规则表选择器，单改校验不能保证生成类型一致。

```sc
machine M {
  events { GO(id: number) STOP(id: number) }
  ruleset choose(event: GO | STOP) { _ => true }
  initial A
  state A { on GO | STOP -> C }
  choice C { match choose(event) { _ if event.id > 0 => B | _ => B } }
  final B
}
```

`if`、`B(event.id)`（B 有对应状态参数）、`assign { x = event.id }`（声明数值上下文 x）三种读法在验证时都报 Unknown field。按维护者裁定，TASK-103 对选择器保留纯业务来源共有的字段，臂内的 `event.` 只提示合法的 `type`，模式同名绑定仍按实际类型补全。本次不改变校验或生成。

### 已验证的绕法与待裁定项

在上述用规则表选择的模型中加入 `facts(event: GO | STOP) { sharedId = event.id }`，三处改读 `facts.sharedId`，Langium 实测均无诊断。要求事实域覆盖所有可达事件，含生命周期的入口仍需分开建模。直接以 `ctx.*` 选择时不能套用此绕法。

决定是否让纯业务入口的 choice 臂直接读取公共载荷，或长期保持仅选择器可直接访问载荷。若开放，须同时核对连续分流、共享和混合触发、模式遮蔽、字段导航及 Pure / Effect 严格类型与执行一致性，不引入平台事件标签。暂不立项。
<!-- SECTION:DESCRIPTION:END -->
