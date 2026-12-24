---
id: DRAFT-14
title: 保留 facts 转取可选字段的缺失类型，防止必填槽位收到 undefined
status: Draft
assignee: []
created_date: '2026-12-24T15:55:02Z'
updated_date: '2026-12-24T16:36:57Z'
labels:
  - dsl
  - types
  - validation
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
来源 TASK-71 对照，640ff2c 与 588040f 均可复现。最小模型如下。

```sc
type Row = { memo?: string }
machine Forward {
  events { GO(row: Row) }
  actions { show(text: string) }
  facts { label = event.row.memo }
  ruleset take -> boolean { _ => true }
  initial Start
  state Start { on GO -> match take { _ => Done / show(facts.label) } }
  final Done
}
```

两版 validate --json 均零诊断，generate 成功，TypeScript 7.1.2 strict 拒绝这一调用（TS2345）。以报错时仍生成的 JS 单独验证，GO({}) 会使 show 收到 undefined。此处没有规则结果的缺失值检查。588040f 的 machine-values.ts 在 infer 对规则路径过滤 undefined，登记 fact 类型时沿用这个结果。建议先查清来源可选与不同事件缺字段的区别，再覆盖别名、嵌套、动作参数和状态实参。

绕法已验。若宿主接受缺失，将参数改成 `text: string | undefined`，两版严格编译通过，宿主须显式处理缺值。宿主要求字符串时，使用有键与无键记录的联合、匹配与显式字符串条件再调用，空字符串保留，缺键或值为 undefined 时跳过调用。外部类型会改变，须同步宿主约束。不要靠 any。

待裁定。建议在证实可能缺失且消费槽位必填时优先报 Error，同时保留已守卫的合法读取。评估与规则惰性必填检查、多事件投影、Pure 和 Effect 生成类型的兼容性。
<!-- SECTION:DESCRIPTION:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
与 DRAFT-15 共用 docs/adr/0016-optional-value-narrowing.md。先在 60e6bb1 对照声明可选、多事件缺字段、计时器和规则惰性边界，用 CLI、浏览器入口、Pure / Effect 严格编译与 Actor 验证迁移。影响合法模型时先请维护者裁定，再单独立项封堵必填槽位。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
TASK-71 双入口与独立复核。新旧版 validate 均零诊断，生成双入口 strict 均报 TS2345，继续运行生成 JS 时两端均实收 undefined。更推荐保留原签名，新增 checked -> Option<string>，只在 facts.label is string 时构造 Some，从 Some(text) 调用 show(text)，缺失走 Skip。若必须经 take 分流，先将本次读值传给内部 PASS(text: string | undefined)，再在 checked 验证。两种写法均在 588040f 上经 Pure / Effect 各 7 组输入核验，空串保留。不要用含空记录的联合替代原 Row，TS 会放宽宿主输入。见 docs/discussions/2026-12-24-syntax-blind-trial.md 及复核包 safe-retain、compact-facts。

ADR 0016（Draft），基线 60e6bb1。可选 memo 转交 show 零诊断，emit-pkg --effect 后 strict 在 index.ts 报 TS2345、effect.ts 报 TS2322。两端实际收到 undefined。先检查类型再以 Option.Some 传值可保持签名，缺键与显式 undefined 跳过，空串保留。另有 A(n) / B 在 facts 先构造 Count(event.n)，即使用 event.type 保护返回值也报 TS2345。改为转取 raw 后仅在 A 臂消费，规则在 CLI、浏览器和生成双入口均得 8 / 0。

兼容性待裁定。guard-actor.test.ts 的 Stable 单独校验零诊断，公开类型和原消费测试均通过。计时器仅传 type，双入口 Actor 的 later 轨迹实测 boxed.value 为 undefined。显式 raw = event.type == "GO" and event.ok、boxed = Flag(facts.raw) 后为 false，保持公开类型和三个状态结局。建议在生命周期引用处报 Error 并显式迁移，备选为未消费构造保留例外。维持 ADR 0010 的结果警告及命中后检查，不把 facts 中已执行的构造误判成惰性结果。按要求待裁定后立项。
<!-- SECTION:NOTES:END -->
