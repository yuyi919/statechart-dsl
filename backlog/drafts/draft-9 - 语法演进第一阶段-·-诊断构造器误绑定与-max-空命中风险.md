---
id: DRAFT-9
title: 语法演进第一阶段 · 诊断构造器误绑定与 max 空命中风险
status: Draft
assignee: []
created_date: '2026-12-23T10:06:11Z'
labels:
  - dsl
  - syntax
  - validation
  - rules
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
源自 Issue #4、#2 与 Gemini 对 `max` 的复核。基线 `8882298`，见本地交接稿 `docs/adr/0009-syntax-review-handoff.md` 及 ADR 0004、0007。优先让作者在校验时发现可能走错的分支和误读的数值，保留旧模型的绑定、求值及证据。

## 两项优先诊断，可分别裁定

- **名义错误误绑定**。当 `reply` 为 `Result<string, Timeout | Denied>`，输入 `Result.Err(Denied("blocked"))`，`event.reply is Result.Err(Timeout)` 无相关诊断却命中，变量 `Timeout` 绑定整个拒绝值。实测改为 `Timeout()` 才只匹配超时，忽略任意错误可用 `_`。建议裸绑定与可见错误构造器同名时在名字处给 Warning。比较按绑定是否被读取来降低误报的效果。有意绑定可重命名并同步引用，保留 `error-runtime.test.ts` 的同名用例。禁止按大小写改义或自动加括号。
- **`max` 缺少 `_`**。建议第一阶段就在声明处给 Warning，明确提示「无分支命中时默认返回 0，请确认这符合业务含义或显式写出兜底」。检查所有无兜底的 `max`，不依赖能否推断负数域。`skills/stateclause/examples/triage.sc` 的 `peak` 在阈值 70 下实测，两臂同中为 `-2`，仅重复命中为 `-5`，`score=69, repeat=false` 时无诊断却得到更大的 `0`。全负数命中时算法正确，风险在于把空命中当成真实峰值。

显式 `_ => 0` 只适用于业务确实以零兜底的情况。实测它保留上述数值，但无命中的 `matchedArms` 从空列表变为一条 wildcard，按 ADR 0004 不产生贡献。不要自动补写。警告落地时需同步审视 ADR 0004 省略冗余兜底的建议、示例意图及 `skill.test.ts` 的零诊断断言。强制兜底或改变结果类型留到第四阶段。

## 同批排查

- `event.t is Tone.Loud(n) and n > 1 => n` 会报两处 `n` 不可用。改用 `where` 后实测 `Tone.Loud(7)` 返回 7。建议在诊断中指出作用域和修法，保留现有 `and/or` 规则。
- `A(n: number)` 与 `B` 共存时，B 的 `event.n` 在条件中为 `undefined`，直接返回给必填 `number` 会抛错。可先按 `event.type` 分支再读，或明确允许 `undefined`。评估仅对可证明缺失的必填结果提前诊断，覆盖经 facts 转取和构造参数。

## 裁定证据

比较 CLI、LSP 和浏览器的定位及误报率。用同批输入对照零 `eval`、CLI 规则求值与 Pure / Effect 编译规则的分支、绑定、结果、轨迹及贡献。按意图给出可选修复，复查手册、VS Code、示例、系统提示词与独立 Skill。若诊断改变旧模型含义，保留原行为并记录反例。
<!-- SECTION:DESCRIPTION:END -->
