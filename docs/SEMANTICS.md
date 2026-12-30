# 从输入到查询

1. 浏览器先解析、链接、校验。lexer 和 parser 的错误已经进入 Langium 文档诊断。对外行列从 1 开始，结束列指向末字符之后的位置。有诊断码时，浏览器和 CLI JSON 通过 `code` 返回。无效更新保留当前 bundle 和版本，成功更新可回滚。普通事件域内的事件路径按声明域校验。可选域解包后的绑定遵循普通模式规则。若能确定某种事件会在命中臂缺少必填字段，校验器发出警告，运行时仍检查实际值。
2. 先按输入形态和标签分派，只计算当前表可见的 facts。事实按依赖顺序计算，环为错误。条件按声明顺序匹配。first 取首项，collect 保留重复项，sum 累加，max 在实际命中值中取最大，count 统计命中的条件臂。无命中默认值及警告详见[语法手册](DSL-SYNTAX.md)。显式兜底在轨迹中可见。可选事件表的 `None` 是独立命中，保留分支编号并参与贡献。
3. `toReasonerFacts` 返回待转换的种子。sum 的 25 和 15 对应一条 40 和两条贡献，max 也保留未胜出的贡献。count 每条命中贡献 1，即使两个条件相同也保留各自的 ruleId。无命中时 sum 和 count 依然导出 0。collect 空数组没有主事实。不可表示的值抛出 TypeError，保留求值轨迹。
4. 宿主决定何时将标量转换为 Term 并断言。事实库不自动同步规则版本。物化后 alice 的三条 withdraw 路径与 bob 的一条路径默认产生两个结论。`dedupe: "none"` 逐路径返回。在两次 `stopReason` 都是 `exhausted` 时比较答案集合。主证明取首次发现者。
5. `collectProofFactIds` 提取证明叶节点，`collectBaseEvidenceIds` 要使用同一事实库。缺失与环路见 `unresolvedIds`。撤回不自动清除下游物化结果。

## 查询与失败

按 [ADR 0007](adr/0007-builtin-adt-errors.md)，默认或显式 `first` 的 `-> T fails E` 等价于 `-> Result<T, E>`。每个分支都要返回完整结果。显式 `collect -> Result<T, E>[]` 按命中顺序保留每项，包括重复的 Err。first 零命中或执行超出步数预算会中止求值。

规则返回 Err 时可继续匹配。Actor 成功交付 Err 走 `onDone`，可在 [`match event.output`](DSL-SYNTAX.md#调用结果与分支条件) 中直接解构。分支 `if` 筛选目标，不改变选择规则的结果、`matchedArms` 或贡献。Pure 的 Promise 拒绝走 `onError`，拒绝值为 `unknown`。Effect Actor 的 `EffectFailure<E>` 保留原始 Cause，可区分业务失败、缺陷和中断。

## 转移守卫与规则求值

`on A | B` 在原位置依次展开为两条同体转移。投递 `B` 时仅尝试 `B` 对应的分支，不额外执行 `A` 的守卫。子状态未消费的事件仍可由父态处理。IR 和可执行产物按事件保留顺序与字段类型，详见 [ADR 0017](adr/0017-mixed-guards-and-shared-events.md)。

`[guard locked or ruleset needsReview(event)]` 从左到右短路。若已锁定，不会计算规则或其事实。每个到达的引用按转移前的上下文独立求值。必选事件域显式传 `event`，[可选事件域](DSL-SYNTAX.md#显式可选事件域)传 `Option.Some(event)` 或 `Option.None`。定时器、初始进入、容器完成和调用分支没有当前业务事件，可明确传 `Option.None`、用无事件规则，或在调用点传值给具名判断。能证明本次触发缺少必填值时，引用处报 `missing-guard-event-field`。规则守卫动态返回非布尔值时抛出 `TypeError`。

对[带默认体的守卫](DSL-SYNTAX.md#宿主守卫的默认体)，创建机器时按槽选定同步函数。未提供时运行默认体，显式实现返回 `false` 时本次判断为假，抛错时原样传播。两者都不会再次求默认体。默认体读取本次转移前的 `ctx` 和按值传入的实参。独立规则求值不会执行它，也不会要求宿主接线。

CLI `eval` 和浏览器解释器可单独核对规则值、事实及 `matchedArms`。它们不执行宿主守卫或转移。用 [MCP 离线回放](MCP.md) 可核对给定替身下的短路、动作顺序与状态。真实宿主实现及异步完成路径仍需运行生成的 Actor。见[转移守卫](DSL-SYNTAX.md#转移守卫)。

## 有限数与求值错误

[数值表达式](DSL-SYNTAX.md#数值表达式)按 IEEE 754 双精度计算，`-0` 归一为 `0`。非有限字面量和静态已知的零除数在校验时就会报错。运行时逐步检查实际参与算术的操作数和结果。字符串、缺失值、`NaN`、无穷大和正负零除数都会导致求值失败。

`facts`、`first`、`collect` 的单项、命中轨迹的绑定及终态 `output` 直接给出数字时，该数也须有限。这项检查包括它们在 DSL 中构造值时传入的数字参数，不递归遍历宿主传入的整个对象。`max` 和 `sum` 逐项检查，`sum` 还检查每个中间和。例如前两臂各贡献宿主传入的 `1e308`，第二次相加就会溢出，后续能抵消的贡献也不会再计算。

`and` 与 `or` 从左到右短路。未命中臂的右值、未采用的兜底和跳过的守卫实参都不求值。例如 `ctx.parts != 0 => ctx.total / ctx.parts` 只在分母非零时执行除法。所有 `facts` 都先于规则臂计算，所以把除法提到单独的事实中会绕过这层保护。CLI 和浏览器的一次求值报告只计算一遍事实，各规则共享这份快照，各自保留步数预算。`choice` 分支引用选择器路径时也复用本次选中的值。

动态失败时，CLI `eval --json` 和浏览器 `evalStatechartSource` 返回 `ok: false`、`error` 和空的 `facts`、`results`，CLI 以非零状态退出。直接调用浏览器 bundle 或 Pure、Effect 共用的规则函数会抛出求值错误。不会发布部分贡献，也不会将错误当作 Actor 业务失败。

例如 `Division by zero at line 2, offset 43 (tax#1)` 表示 `tax` 的第二臂除零。`line` 从 1 开始，`offset` 从源码开头按 UTF-16 码元从 0 计数。非数值操作数或溢出时消息以 `Expected a finite number at` 开头。事实求值时还没有 `ruleId`，只报告位置。详见 [ADR 0014](adr/0014-numeric-expressions.md)。

## 缺失字段

校验时，若 `facts` 转取的所有已知记录或单变体 `data` 都没有声明某字段，且没有开放类型候选，则在首个错误字段报 `unknown-fact-field`。可选字段、仅部分事件或联合成员声明的字段仍可读取，使用时须考虑缺值。

浏览器解释器和生成的 v6 规则都按当前事件读取字段。条件和 `facts` 中直接读取缺失路径得到 `undefined`，包括中途缺少对象的嵌套路径。`facts` 保留可选性。确定触发事件只能排除其他事件缺字段的情形，不能排除这条记录自身允许的缺值。

必填构造参数在调用时检查。`facts` 中的构造先于规则臂，条件内的构造遵守短路。已知可能缺值时校验报错。只预计算当前规则可见的事实，包括未被引用的可见事实。即便同一事件名也不能跨必选与可选域共享事件事实。分支右值及其中的构造只在命中或采用兜底时检查。若宿主输入使必填路径实际得到 `undefined`，求值抛出 `TypeError`，消息包含机器名或分支 ID 及读取路径。聚合策略在汇总前检查每个命中项，未选用的兜底不求值。

例如 `Option.Some(event.n)` 缺少 `n` 时，`Option<number>` 会报错，`Option<number | undefined>` 则保留自有字段 `value: undefined`。两种情况都不会变成 `Option.None`。

## 分支绑定

记录模式先要求自有键，再捕获字段值。捕获的值可能是 `undefined`。`if` 的正向模式检查沿顶层 `and` 从左到右收窄同一个绑定，不重复读取原字段。内层模式的局部名只在自己的条件里可见，规则的 `matchedArms.bindings` 记录外层模式实际捕获的值。未通过条件的分支不产生证据。见[可选字段的三种输入](DSL-SYNTAX.md#用-if-收窄本臂绑定)。

## 事实种子的表示范围

[`toReasonerFacts`](../packages/statechart-compiler/src/runtime/reasoner-facts.ts) 接受字符串、布尔值、有限数值和只携带这些标量的扁平标签值。参数以主体开头，标签值追加 `_tag` 和各载荷，跳过 `_adt`。例如 `PaymentDeclined("limit")` 默认导出 `["user", "PaymentDeclined", "limit"]`。

派生项本身为 `undefined` 时省略该条 `fact_<name>`。结果或载荷中的 `undefined`、`null`、非有限数和嵌套对象均无法表示。即使主结果为数字，只要派生项包含 `Result.Err(PaymentDeclined("limit"))`，整个导出也会抛出 `TypeError`。同一限制适用于每个 collect 项。调用者仍可读取完整轨迹，见[导出回归测试](../packages/statechart-compiler/tests/seed-export.test.ts)。

[ADR 0004](adr/0004-rule-results-and-evidence.md) 已裁定 TASK-6.3 与 TASK-6.4。跨版本证据身份、增量撤回和宿主融合仍待 DRAFT-3 讨论。最短证明和枚举所有历史支持组合不在本版契约内。
