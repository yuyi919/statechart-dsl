# ADR 0009 · StateClause 语法提案评审交接提示词

状态 `Draft`

> 临时保留 DRAFT-9 至 DRAFT-12 的评审依据。下文是当时的交接提示词，后续工作以 Backlog 任务与分阶段 ADR 为准。[ADR 0015](0015-single-target.md) 已将 `always` 无事件转移定为非目标，不再单独立项或观察。

请接手 StateClause 的语法设计评审，基于下列考察给维护者一份分项裁定建议。本文是临时交接稿，所有建议均待裁定。本轮只读，不实施、不建单、不改 Issue、不提交或推送。

## 从哪里接手

评审基线为 `feat/stateclause-skill` 的 `8882298`。先读 [AGENTS.md](../../AGENTS.md) 和 [语法演进 Skill](../../.agents/skills/dsl-syntax-evolution/SKILL.md)。若当前版本已变化，先核对差异。将 Issue 中的方案视为待评估的输入。

- MiniMax M4 的 [#2 规则层表达力](https://github.com/yuyi919/statechart-dsl/issues/2) 与 [#3 声明歧义](https://github.com/yuyi919/statechart-dsl/issues/3) 是同一轮评审的两部分，共用一份摘要。
- Kimi 的 [#4 构造器、模式与分支](https://github.com/yuyi919/statechart-dsl/issues/4) 优先处理静默改义，再统一分流语法。
- 现行约定见 [ADR 0004](0004-rule-results-and-evidence.md)、[0005](0005-module-binding.md)、[0007](0007-builtin-adt-errors.md)、[0008](0008-reserved-names.md)。通过 Backlog CLI 回读 DRAFT-7 的保留字取舍与 DRAFT-8 的 Pure / Effect 契约边界。

## 优先复核的两件事

### 1. 少写括号会让拒付进入超时分支

上一轮用浏览器零 `eval` 求值器实测。设 `event.reply` 的类型为 `Result<string, Timeout | Denied>`，传入 `Result.Err(Denied("blocked"))`。以下两种条件均无诊断。

| 条件                                   | 实际结果                                    |
| -------------------------------------- | ------------------------------------------- |
| `event.reply is Result.Err(Timeout)`   | 命中，变量 `Timeout` 绑定了整个 `Denied` 值 |
| `event.reply is Result.Err(Timeout())` | 不命中，只匹配超时                          |

先评估在裸绑定与可见名义错误同名时给出定位到名称的警告。区分匹配超时 `Timeout()`、忽略任意错误 `_` 和有意绑定后读取三种意图。最后一种已有[回归用例](../../packages/statechart-compiler/tests/error-runtime.test.ts)，不可自动改写。请比较误报率及 Quick Fix 的安全条件。暂不按大小写重新解释既有绑定。当前 `Option.None()`、`Mood.Calm()` 在值位置会报错，统一零参写法需另议兼容期。

### 2. 直接对调用结果分流

对照 [PaymentCheck](../../examples/models/features/payment-check.sc) 与 [Lookup](../../skills/stateclause/examples/lookup.sc)。现有 `onDone` 可以直接转入 `choice`，不必额外嵌套普通状态。真正的成本在于仅为分类而将瞬时结果写入 `ctx`。若输出还要复用该结果，仍需保留数据。

优先评估 `invoke` 内的 `onDone -> match event.output`。这是候选语法。先限定规则集名、`ctx.*` 和当前作用域合法的 `event.*`，保留单次求值、穷尽性、旧快照读取及 `choice` 禁止动作的约束。区分 Actor 成功交付 `Result.Err`、调用失败、父机取消和容器完成。容器的 `onDone` 没有调用结果可读。

## 其余提案如何取舍

| 顺序       | 交接建议与待裁定问题                                                                                                                                                                                                    |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 同步评估   | 将 `where` 扩展到 `match` 和 `choice` 臂。带条件的模式不能单独证明已覆盖整类值。优先沿用现有绑定作用域，暂不增加逗号合取。另查跨事件字段缺失时，哪些返回值风险可以提前诊断。                                            |
| 下一批     | 分开评估守卫布尔组合和 `[ruleset needsReview]`。明确短路顺序、布尔结果、缺省分支与重复求值。`count` 可先对照 `sum` 每臂返回 `1`，核对空命中、命中轨迹和规则贡献。                                                       |
| 独立提案   | 算术、小数和一元负号先核对规则臂边界、时长词法、除零及跨端数值语义。                                                                                                                                                    |
| 有迁移成本 | 普通 `first` 缺兜底目前为警告，作为 `choice` 选择器时为错误。评估能否证明穷尽再决定是否收紧。`max` 空命中返回 `0`，全负数有命中时取实际最大值。改变默认值会影响规则证据。`collect` 可先推荐数组返回类型，保留元素写法。 |
| 暂不建议   | 保留 `first` 的 `-> T fails E`，两种目标都返回完整 `Result<T, E>`，不隐式补 `Ok`。暂不强制 `param.`、`keep`、扩大保留字或全局声明分隔符。换前缀仍可能发生遮蔽，按区块禁用 `fails` 还会让现有拆块写法失效。              |

## 兼容性反例

以下是上一轮在[当前文法](../../packages/statechart-compiler/src/language/statechart.langium)下实测的行为。对新文法的影响仍需原型验证。

- `ctx.n > 0 => ctx.n -1 == ctx.n => 2 _ => 0` 是合法的三臂规则。`n` 为 `1`、`-1`、`0` 时依次返回 `1`、`2`、`0`。允许减法后，前臂可能吞掉下一臂开头的 `-1`。验证时同时比较有无 `|` 的版本。
- `actions { log requires Audit, record }` 当前声明一个动作并请求两个服务。删去服务 `record` 会报未知服务。若逗号也分隔声明，必须先解决服务列表的结束位置。
- `actions { log fails Declined }` 会随同目录新增 `error Declined` 从通过变为报错。保留三个动作名可拆成 `actions { log } actions { fails } actions { Declined }`。`where` 和 `match` 已保留，`strategy` 刚按 ADR 0008 开放。
- `event.t is Tone.Loud(n) and n > 1 => n` 中的 `n` 不可用。将 `and` 换为 `where`，传入 `Tone.Loud(7)` 实测返回 `7`。

## 请交回什么

按优先级列出「建议采纳、需实验证据、暂不采纳」及对应 Issue。每项说明最小问题、现有绕法、旧模型是否改义、诊断或迁移路径，以及什么证据会改变建议。重点给出前两项可以分别裁定的最小范围。

对需验证的方案，列出 Pure、Effect、规则求值和浏览器零 `eval` 的对照项，注明手册、LSP、TextMate、VS Code、示例、系统提示词及独立 Skill 的同步范围。若旧模型的解析、引用、命中轨迹或生命周期意外改变，先保留现状并报告最小反例。

可为后续隔离盲测拟题，比较只读系统提示词与只读独立 Skill 两组的首次校验、行为正确性及诊断后修复率。特别统计「校验通过但走错分支」。本轮不启动盲测。
