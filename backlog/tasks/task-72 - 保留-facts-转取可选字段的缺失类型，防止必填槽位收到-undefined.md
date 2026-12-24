---
id: TASK-72
title: 保留 facts 转取可选字段的缺失类型，防止必填槽位收到 undefined
status: Done
assignee:
  - '@codex'
created_date: '2026-12-24T15:55:02Z'
updated_date: '2026-12-24T17:07:58Z'
labels:
  - dsl
  - types
  - validation
dependencies: []
documentation:
  - docs/adr/0016-optional-value-narrowing.md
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

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 动作、守卫、状态与构造等必填实参保留声明可选和显式 undefined，覆盖别名、嵌套与 facts 链，给出精确 Error，允许合法受保护读取及可缺值槽位。
- [x] #2 区分触发事件缺字段和字段本身可选，合法事件路径的生成类型通过 strict，保留 ADR 0010 警告与结果惰性检查。
- [x] #3 facts 中立即执行的必填构造对业务与生命周期缺值均报 Error，显式迁移 Stable 并核验原公开类型和 Actor 行为。
- [x] #4 完成 CLI、LSP、浏览器零 eval、Pure / Effect 严格类型与真实 Actor 验收，同步手册、提示词与独立 Skill。
- [x] #5 通过 build:packages、专项测试、verify、check-generated，独立提交后衔接 DRAFT-15。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
与 DRAFT-15 共用 docs/adr/0016-optional-value-narrowing.md。先在 60e6bb1 对照声明可选、多事件缺字段、计时器和规则惰性边界，用 CLI、浏览器入口、Pure / Effect 严格编译与 Actor 验证迁移。影响合法模型时先请维护者裁定，再单独立项封堵必填槽位。

维护者裁定生命周期也报 Error，显式迁移 Stable，保留公开签名。先复现可选、事件缺字段与立即构造问题，再分别修复值推导、实际触发器及生成 TS，复核受保护读取、规则惰性与迁移。按 ADR 0016 执行双目标、CLI / LSP、浏览器与全量验证并独立提交。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
TASK-71 双入口与独立复核。新旧版 validate 均零诊断，生成双入口 strict 均报 TS2345，继续运行生成 JS 时两端均实收 undefined。更推荐保留原签名，新增 checked -> Option<string>，只在 facts.label is string 时构造 Some，从 Some(text) 调用 show(text)，缺失走 Skip。若必须经 take 分流，先将本次读值传给内部 PASS(text: string | undefined)，再在 checked 验证。两种写法均在 588040f 上经 Pure / Effect 各 7 组输入核验，空串保留。不要用含空记录的联合替代原 Row，TS 会放宽宿主输入。见 docs/discussions/2026-12-24-syntax-blind-trial.md 及复核包 safe-retain、compact-facts。

ADR 0016（Draft），基线 60e6bb1。可选 memo 转交 show 零诊断，emit-pkg --effect 后 strict 在 index.ts 报 TS2345、effect.ts 报 TS2322。两端实际收到 undefined。先检查类型再以 Option.Some 传值可保持签名，缺键与显式 undefined 跳过，空串保留。另有 A(n) / B 在 facts 先构造 Count(event.n)，即使用 event.type 保护返回值也报 TS2345。改为转取 raw 后仅在 A 臂消费，规则在 CLI、浏览器和生成双入口均得 8 / 0。

兼容性待裁定。guard-actor.test.ts 的 Stable 单独校验零诊断，公开类型和原消费测试均通过。计时器仅传 type，双入口 Actor 的 later 轨迹实测 boxed.value 为 undefined。显式 raw = event.type == "GO" and event.ok、boxed = Flag(facts.raw) 后为 false，保持公开类型和三个状态结局。建议在生命周期引用处报 Error 并显式迁移，备选为未消费构造保留例外。维持 ADR 0010 的结果警告及命中后检查，不把 facts 中已执行的构造误判成惰性结果。按要求待裁定后立项。

维护者确认立即构造的生命周期路径一并报 Error。已迁移 Stable 并保留其公开布尔签名及 GO / 超时行为。第一轮 verify 通过 992 项，独立审查复现跨区、历史恢复、同名 output 和可选联合投影边界，已补双目标复测。继续核对整记录与内建包装的生命周期投影，待最终全量回归。

最终回归。原可选字段模型在 CLI validate --json 以 1 退出，LSP 和浏览器定位同一实参。立即构造覆盖事件、整记录、Option / Result 转取和仅收到 type 的生命周期守卫及 choice。额外独立重放 7 组反例，验证双端严格编译、并行 / 历史触发、保留父状态、调用结果隔离。纯转取与受保护读取继续通过，选中缺值结果仍在求值时报错。并行分支可能同时进入历史时保守合并触发器。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
按 ADR 0016 保留缺值来源，在必填槽位和立即构造处拒绝不安全传值。显式迁移 Stable，公开签名、GO 与计时结果不变。同步 Pure / Effect、CLI、浏览器、LSP、手册、提示词与独立 Skill。包构建、147 项发射和诊断专项、87 项文档及可选值专项均通过。干净检出复跑 pnpm run build:packages、pnpm run verify（97 文件 1014 测试和隔离/生产检查）、node scripts/check-generated.mjs 通过。where 收窄另按 DRAFT-15 实施。
<!-- SECTION:FINAL_SUMMARY:END -->
