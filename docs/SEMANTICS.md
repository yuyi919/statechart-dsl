# 从输入到查询

1. 浏览器先解析、链接、校验。lexer 和 parser 的错误已经进入 Langium 文档诊断。对外行列从 1 开始，结束列指向末字符之后的位置。有诊断码时，浏览器和 CLI JSON 通过 `code` 返回。无效更新保留当前 bundle 和版本，成功更新可回滚。事件路径按本机事件参数并集校验。若能确定某种事件会在命中臂缺少必填字段，校验器发出警告，运行时仍检查实际值。
2. 本轮 facts 按依赖顺序计算，环为错误。条件按声明顺序匹配。first 取首项，collect 保留重复项，sum 累加，max 在实际命中值中取最大，count 统计命中的条件臂。无命中默认值及警告详见[语法手册](DSL-SYNTAX.md)。显式兜底在轨迹中可见。
3. `toReasonerFacts` 返回待转换的种子。sum 的 25 和 15 对应一条 40 和两条贡献，max 也保留未胜出的贡献。count 每条命中贡献 1，即使两个条件相同也保留各自的 ruleId。无命中时 sum 和 count 依然导出 0。collect 空数组没有主事实。不可表示的值抛出 TypeError，保留求值轨迹。
4. 宿主决定何时将标量转换为 Term 并断言。事实库不自动同步规则版本。物化后 alice 的三条 withdraw 路径与 bob 的一条路径默认产生两个结论。`dedupe: "none"` 逐路径返回。在两次 `stopReason` 都是 `exhausted` 时比较答案集合。主证明取首次发现者。
5. `collectProofFactIds` 提取证明叶节点，`collectBaseEvidenceIds` 要使用同一事实库。缺失与环路见 `unresolvedIds`。撤回不自动清除下游物化结果。

## 查询与失败

按 [ADR 0007](adr/0007-builtin-adt-errors.md)，默认或显式 `first` 的 `-> T fails E` 等价于 `-> Result<T, E>`。每个分支都要返回完整结果。显式 `collect -> Result<T, E>` 按命中顺序保留每项，包括重复的 Err。first 零命中或执行超出步数预算会中止求值。

规则返回 Err 时可继续匹配。Actor 成功交付 Err 走 `onDone`，可在 [`match event.output`](DSL-SYNTAX.md#调用结果与分支条件) 中直接解构。分支 `where` 筛选目标，不改变选择规则的结果、`matchedArms` 或贡献。Pure 的 Promise 拒绝走 `onError`，拒绝值为 `unknown`。Effect Actor 的 `EffectFailure<E>` 保留原始 Cause，可区分业务失败、缺陷和中断。

## 转移守卫与规则求值

`[ruleset needsReview]` 使用当前上下文和事件计算一次规则结果。来自定时器、容器完成和调用的事件只提供 `type`。同名业务字段不能从平台载荷取值。能证明本次触发缺少必填值时，引用处报 `missing-guard-event-field`。动态输入使规则返回非布尔值时，生成的守卫抛出 `TypeError`，例如字符串 `"false"` 不会让转移通过。

CLI `eval` 和浏览器解释器可单独核对规则值、事实及 `matchedArms`。它们不执行宿主守卫或转移。要核对短路、动作与状态，请运行生成的 Actor。见[转移守卫](DSL-SYNTAX.md#转移守卫)。

## 缺失字段

浏览器解释器和两代 TypeScript 生成器都按当前事件读取字段。条件和 facts 中缺失的路径为 `undefined`，包括中途缺少对象的嵌套路径。仅当分支命中或实际采用兜底时，才检查返回值和各层构造参数。若路径值为 `undefined` 且对应类型不允许该值，求值抛出 `TypeError`，消息包含分支 ID 和读取路径。这同样适用于通过 facts 读回的值。聚合策略在汇总前检查每个命中项，未选用的兜底不求值。

例如 `Option.Some(event.n)` 缺少 `n` 时，`Option<number>` 会报错，`Option<number | undefined>` 则保留自有字段 `value: undefined`。两种情况都不会变成 `Option.None`。

## 事实种子的表示范围

[`toReasonerFacts`](../packages/statechart-compiler/src/runtime/live-rules.ts) 接受字符串、布尔值、有限数值和只携带这些标量的扁平标签值。参数以主体开头，标签值追加 `_tag` 和各载荷，跳过 `_adt`。例如 `PaymentDeclined("limit")` 默认导出 `["user", "PaymentDeclined", "limit"]`。

派生项本身为 `undefined` 时省略该条 `fact_<name>`。结果或载荷中的 `undefined`、`null`、非有限数和嵌套对象均无法表示。即使主结果为数字，只要派生项包含 `Result.Err(PaymentDeclined("limit"))`，整个导出也会抛出 `TypeError`。同一限制适用于每个 collect 项。调用者仍可读取完整轨迹，见[导出回归测试](../packages/statechart-compiler/tests/seed-export.test.ts)。

[ADR 0004](adr/0004-rule-results-and-evidence.md) 已裁定 TASK-6.3 与 TASK-6.4。跨版本证据身份、增量撤回和宿主融合仍待 DRAFT-3 讨论。最短证明和枚举所有历史支持组合不在本版契约内。
