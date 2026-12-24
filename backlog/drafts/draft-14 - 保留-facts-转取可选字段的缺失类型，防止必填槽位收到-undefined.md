---
id: DRAFT-14
title: 保留 facts 转取可选字段的缺失类型，防止必填槽位收到 undefined
status: Draft
assignee: []
created_date: '2026-12-24T15:55:02Z'
updated_date: '2026-12-24T16:10:02Z'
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

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
TASK-71 双入口与独立复核。新旧版 validate 均零诊断，生成双入口 strict 均报 TS2345，继续运行生成 JS 时两端均实收 undefined。更推荐保留原签名，新增 checked -> Option<string>，只在 facts.label is string 时构造 Some，从 Some(text) 调用 show(text)，缺失走 Skip。若必须经 take 分流，先将本次读值传给内部 PASS(text: string | undefined)，再在 checked 验证。两种写法均在 588040f 上经 Pure / Effect 各 7 组输入核验，空串保留。不要用含空记录的联合替代原 Row，TS 会放宽宿主输入。见 docs/discussions/2026-12-24-syntax-blind-trial.md 及复核包 safe-retain、compact-facts。
<!-- SECTION:NOTES:END -->
