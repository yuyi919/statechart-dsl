# ADR 0024 · 模式守卫使用上下文词 `if`

状态 `Accepted`

## 决定

TASK-118。模式命中后筛选分支用 `if`，进入状态时的类型精化仍用 `where { … }`。前者为假会继续尝试下一臂，后者要求进入状态之前满足契约。例子见[票据审核](../../examples/models/features/pattern-if.sc)。

- `ctx.value is Option.Some(n) if n > 0`，以及事件 `match`、调用结果 `match` 和 `choice` 中的 `Option.Some(n) if n > 0 => Valid` 共用原有布尔条件。守卫仍吸收后续布尔表达式。作用域、局部证明、穷尽性与求值顺序不变，AST 保留 `whereClause`，IR 保留 `where`。
- 将 `if` 纳入 `ActionName`。按 [ADR 0008](0008-reserved-names.md) 允许同名字段、事件和相邻的槽位。无分隔符事实中 `x = ctx.n is number if = true` 的 `if` 是下一项的名称。拒绝新增全局保留字和一般条件表达式，内建类型保护不变。
- 一次迁移，拒绝长期保留两种等价拼法。仅在这两类模式守卫的文法位置识别旧词以恢复语法树，校验在原词报 `legacy-pattern-where` Error。编辑器只在当前无解析错误的文档上替换该词。禁止全文替换，保留精化块、字符串和注释。旧输入不能进入求值或生成。

本决定只替代 [ADR 0011](0011-guarded-routing.md) 和 [ADR 0016](0016-optional-value-narrowing.md) 等先前决策的模式守卫拼法。LSP、TextMate、Mermaid、手册、提示词、Skill 和示例同步迁移。

## 验收与回退

以 `4dadc2b` 上的 44 份模型为基线，按 CST 迁移 12 份中的 41 处守卫，保留 4 处状态精化。扣除词长变化后核对 AST、引用与诊断。比较 CLI、浏览器零 `eval`、Pure 和 Effect 的规则值、事实、绑定、`matchedArms` 及 `ruleId`。若合法名称被吞或分支含义变化，回退关键词迁移。
