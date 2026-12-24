# 旧式校验豁免的影响范围

2026-12-24 · TASK-78 调查，供 DRAFT-12 裁定。本文记录现状和模拟结果，语言契约仍以 [ADR 0012](../adr/0012-guard-composition.md) 和 [ADR 0016](../adr/0016-optional-value-narrowing.md) 为准。

**不宜一次打开全部检查。** 仓内 32 个 `.sc` 文件都能通过模拟，但 5 组原本通过的测试输入会新增 10 个 Error。其中只有 `Dispatch` 现有生成物无法通过严格 TS。其余四组涉及生命周期、故意触发的运行时必填检查或允许缺值的投影。TASK-78 保留现有门槛和夹具，实际重构前后诊断零差异。

## 为什么同一处调用有时才报错

[回归样例](../../packages/statechart-compiler/tests/legacy-validation.test.ts) 同时放入错误的默认值、入口动作和两条转移动作。只改变一处无关语法，得到不同的检查范围。

| 触发条件                                                                                                                   | 现有影响                                                                                                                                                                               |
| -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 普通 `[ok]` 改成 `[(ok)]`、布尔组合或独立规则守卫                                                                          | `strictTransitions` 打开整机的转移调用检查，包括其他转移。单靠这一步不会打开入口、出口、Actor 参数和默认值检查。                                                                       |
| 机内引用内建 ADT、可见声明使用内建 ADT 或存在名义错误、`match` / `choice` 分支有 `where`、调用完成时使用 `onDone -> match` | `checkOperations` 打开宿主调用和初始化检查。同文件未使用的 `error Timeout` 也生效。同目录其他文件的未引用声明无效，经类型引用可达的错误声明生效。                                      |
| 输入、输出、内部或对外事件、子机调用、赋值、`choice`、容器完成、状态参数或细化                                             | 可单独触发 `checkInit`。旧的事件字段检查依据语法标记分工，未完全跟随 `checkOperations`。加上无关的 `error Timeout` 后，同一路径可能同时得到 `Unknown field` 和 `Unknown event field`。 |
| 含数值表达式                                                                                                               | 局部检查覆盖所在默认值、调用的全部实参、守卫组或调用子树，不波及同一转移的其他动作。                                                                                                   |

未打开整机检查时，规则、可选值和部分事件路径仍有独立检查。不要通过引入无关声明或给守卫加括号来修复参数类型。

## 影响清单

以 `9aec833` 为基线，在隔离工作树采集 32 份受版本控制的模型和全量测试实际送入校验器的 1,945 次输入，涉及 84 个测试文件、934 个具名测试。按主文件及有序同目录源码、校验类别去重后得到 1,559 组，其中 125 组处于解析恢复，1,434 组语法完整，后者中 769 组原本没有 Error。

在基线构建物加载时分别强制开启三个开关，保留其他开关的原始值。单测初始化一项时同步调整事件字段检查的分工。按顺序核对诊断码、级别、起止位置及消息。下表按输入分组，同一输入可受多项影响，行间不能相加。

| 对照             | 诊断有变化 | 从通过到报错 | 已报错，诊断变化 |
| ---------------- | ---------: | -----------: | ---------------: |
| 仅宿主调用       |         13 |            5 |                8 |
| 仅初始化         |          1 |            0 |                1 |
| 仅转移           |         10 |            3 |                7 |
| 三者全开         |         14 |            5 |                9 |
| TASK-78 实际交付 |          0 |            0 |                0 |

全开涉及 8 个测试文件中的 8 个具名测试，解析恢复组无变化。32 份模型（`examples` 21、`scripts` 2、`skills` 9）无新增诊断。原有两条 Warning 分别为 `full-syntax-tour.sc` 的 `closed` 不可达、`triage.sc` 的 `peak` 无兜底时返回 0。实际交付的 32 份 IR 和生成源码与拆分前逐一比对相同。

### 5 组新增拒绝

| 夹具                                                                                                                     | 全开新增 | 现有行为与处置建议                                                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------------------------------------ | -------: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [validation-boundaries.test.ts](../../packages/statechart-compiler/tests/validation-boundaries.test.ts#L94) · Dispatch   |        2 | `save(string)` 接收了整个 `event` 和 `onError` 的 `event.error`。Pure 报两处 TS2345，Effect 报两处 TS2322。分别换成 `save(event.user.name)` 和 `save("failed")` 后双端严格编译通过。若需错误详情，交给专用宿主动作格式化。 |
| [emit-pkg.test.ts](../../packages/statechart-compiler/tests/emit-pkg.test.ts#L322) · Search                              |        1 | `idle` 只由 `QUERY` 退出，`exit remember(event.q)` 实际有值。合并所有生命周期事件后才表现为可缺，需按可达退出边判断。                                                                                                      |
| [invoke.test.ts](../../packages/statechart-compiler/tests/invoke.test.ts#L9) · Search / Lengths                          |        3 | `find(event.q)` 在 `GO` 成功，`EMPTY` 故意验证调用宿主前的必填异常。可接受缺值的版本见 `OptionalSearch`。`Lengths` 只由 `GO` 进入，入口动作和 `measure` 的 `event.q.length` 实测均可得到 0 或 5。                          |
| [transition-payload.test.ts](../../packages/statechart-compiler/tests/transition-payload.test.ts#L9) · Delay             |        2 | `after 1s` 的 `missing(event.q)` 和 `show(event.q)` 接口都允许缺值。定时器触发时两处均得到 `undefined`，不会沿用上次 `GO` 的载荷。                                                                                         |
| [optional-values.test.ts](../../packages/statechart-compiler/tests/optional-values.test.ts#L220) · Unavailable / Numeric |        2 | `BAR` 的 `event.row`、`EMPTY` 的 `event.row.n` 由其他事件声明，当前投影到允许缺值的槽位。正常事件得到 `undefined`，`FOO` 只有 `m` 时也缺 `n`，有 `n: 0` 时保留 0。                                                         |

后四组原有生成物均通过严格 TS 和双入口 Actor 核验。`Search` 的 `EMPTY` 会按预期抛出 `Missing required value: Search.find event.q`，这条断言应与静态拒绝策略单独评估。

### 9 组原已拒绝

- `validation-boundaries.test.ts` 的 `Dispatch` 有 6 个负例。分别将事实改读 `event.error`、规则结果改读 `event.output`、守卫改读 `event.missing`、动作改读 `event.unknown`、`onDone` 读错误、`onError` 读输出。4 处字段诊断改由值检查发出，另 2 处保留原错误，均伴随新的参数错配诊断。
- [module.test.ts](../../packages/statechart-compiler/tests/module.test.ts#L153) 的 `Main` 在同目录 `Answer` 歧义之外新增 `Unknown or unavailable value 'Answer.No'`。
- [numeric-syntax.test.ts](../../packages/statechart-compiler/tests/numeric-syntax.test.ts#L107) 的 310 位负数字面量默认值保留非有限数诊断，另增与 `number` 不兼容。
- [fact-projection.test.ts](../../packages/statechart-compiler/tests/fact-projection.test.ts#L68) 的 `event.n` 从 `possibly-undefined` 变为 `Unknown field`。

## 宿主边界和待裁定事项

另造 51 个针对性样例，CLI、真实 stdio LSP 和禁用字符串代码生成的内存模块校验结果一致。25 个在 DSL 阶段被拒绝，26 个生成双入口，其中 10 个通过严格 TS、16 个在两端报错。这组特意包含错配，不能用作仓内失败率。浏览器公开入口只收到主文件，43 个单文件结果一致，8 个多文件中 7 个因缺同目录依赖而不同。重构前后这些结果及 10 次 LSP 编辑均一致。

1. **可证明的类型错配。** 建议优先统一 `Dispatch` 一类实参和静态默认值，再裁定直接 Error 或先 Warning。已验证 `show(event.n)` 改传 `event.text`、`label: string = 1` 改为 `""` 后双端严格编译通过。当前仍应对生成物运行严格 TS。
2. **动态缺值。** 分开考虑可达生命周期触发器、明确允许缺值的槽位、故意验证必填异常的测试。即便改善静态检查，对外部输入仍需保留运行时必填保护。
3. **宿主附加字段。** TS 结构类型允许变量携带额外字段。双端实测 `const e = { type: "EMPTY", row: { n: "oops" } } as const` 能通过严格编译，`observe` 收到字符串。`BAR` 多带 `row`、`FOO` 的 `row` 同时带合法 `m` 和非法 `n` 也可复现。未声明不等于运行时必然缺键。已验证宿主按事件类型校验未知输入、只用允许字段重建对象，嵌套数值验证有限性，可保留 0 和正常数字、丢弃非本分支的键、拒绝无有效分支的输入。是否在生成侧提供更强边界留待单独裁定。
