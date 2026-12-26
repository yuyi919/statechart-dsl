---
id: TASK-96
title: 诊断经 facts 别名读取已知记录中未声明的字段
status: Done
assignee:
  - '@codex'
created_date: '2026-12-26T20:59:20Z'
updated_date: '2026-12-26T21:27:43Z'
labels:
  - compiler
  - validation
  - lsp
dependencies: []
references:
  - DRAFT-29
  - DRAFT-12
  - packages/statechart-compiler/src/language/value-scope.ts
  - packages/statechart-compiler/src/language/value-types.ts
  - examples/models/werewolf/day-phase.sc
  - examples/models/werewolf/types.sc
documentation:
  - docs/adr/0016-optional-value-narrowing.md
  - docs/adr/0019-comparison-and-constants.md
  - docs/adr/0020-fact-field-diagnostics.md
priority: high
type: bug
ordinal: 98000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
DRAFT-29 第 2 项。在 `9c0ab0f`，`type Row = { price: number }` 的 `ctx.row.prcie` 会报未知字段，`facts { copy = ctx.row full = facts.copy.prcie > 0 }` 却能通过校验与严格 TS 编译。输入 `price: 10` 静默命中 `accept#1`，宿主多传拼错的键还能翻转结果。只处理已知记录和具有明确字段的单变体 ADT 转取，DRAFT-12 其余历史豁免另议。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 短 ADR 记录 Warning 与 Error 的兼容性取舍、存量模型检查及迁移方式，区分声明中没有此字段和运行时可能缺值。
- [x] #2 对所有已知候选记录都未声明的字段，含嵌套路径和连续 facts 转取，CLI、LSP、浏览器均定位首个错误字段，诊断码稳定，无重复比较错误。
- [x] #3 不误报开放或未知输入、可选字段及仅部分事件或联合成员具有的字段，保留原有必填检查、受保护读取与规则结果惰性求值。
- [x] #4 将 Basket 正反例纳入回归。改回 `facts.copy.price` 后，`price: 10` 在 CLI、浏览器零 eval、Pure、Effect 和 `./rules` 均得 true 且命中 `accept#0`，生成物通过严格 TS 编译。
- [x] #5 以 DayPhase 的单变体 `Voted.Seats` 作对照。原始 `facts.voted.s1` 仍能拒绝 1 号的重复票，仅将查重路径改为 `facts.voted.s8` 时须在 `s8` 上给出诊断。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 在 44c1c13 按目录校验全部在库 .sc，复验 Basket 与 DayPhase，核对 ADR 0016、0019、DRAFT-12 和 DRAFT-29。先在 ADR 0020 记录诊断级别、已知形状与开放数据边界和迁移方式。
2. 先写失败回归。覆盖拓扑转取、首个错误段、联合与可选值、模式和必填位置，验证 Langium、CLI 和浏览器坐标与诊断码一致。
3. 复用现有字段投影与 CST 分段。仅在 facts 路径可以证明字段未声明时诊断，保留合法事件分支和惰性检查。同步手册、描述符、提示词与独立 Skill。
4. 对照 DayPhase 重复投票与 Basket 正例，严格编译并运行 Pure、Effect 和 ./rules。复查存量模型及相关专项，运行 build:packages、verify、check-generated 和双平台 CI。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
- 在 `44c1c13` 验证初版回归的 12 个失败用例。ADR 0020 采纳 Error。每次沿已知记录或单变体 data 取字段时，只有能排除所有候选才报 `unknown-fact-field`。错误别名不再参与缺值归因，独立的必填读取仍会告警或报错。
- `fact-fields.test.ts` 覆盖 Basket、前向与连续别名、嵌套、部分事件、可选字段、开放输入经 Option 转取、惰性规则臂和 DayPhase。同目录 `types.sc` 与 `day-phase.sc` 实测原查重命中 `ballot#0 / Invalid`，变体仅报 `s8`。CLI `validate`、`eval` 均以 1 拒绝 Basket 错例，即使宿主补上 `prcie`。`generate`、`emit-pkg` 与 `--effect` 均未写出 TS。正例 `price: 10` 在 CLI、浏览器、Pure、Effect 与 `./rules` 均得 true 和 `accept#0`，生成物和调用方通过严格 TS 编译。
- 改动前后按 12 个目录校验仓内 41 份 .sc，完整诊断一致，0 错误、2 条既有警告。另用 18 种类型 × 3 种事件布局 × 4 种转取方式交叉验证，132 个已知拼写错误均被定位，84 个含开放输入的用例均放行。
- `pnpm run build:packages`、17 文件 203 项专项和 `pnpm run verify` 通过。Chromium 156 在 CSP 禁用动态执行时验证正反例。stdio LSP 复验含 emoji 注释的 UTF-16 范围。Linux x64 的 VS Code 1.151.1 开发宿主、独立 VSIX 安装及重载均验证未保存的错段定位和改正后清空。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
经 `facts` 读取确定未声明的字段现在会阻止校验、求值和生成，仅标出首个错误字段。开放数据、可选字段和合法的事件分支保留原有行为。已同步 ADR 0020、手册、提示词、描述符和独立 Skill。依赖额外宿主键的旧模型需显式声明字段或改正拼写。DRAFT-12 其余历史豁免未变。
<!-- SECTION:FINAL_SUMMARY:END -->
