# 状态图与推理术语

| 概念                              | 所在上下文与判断方法                                                                                      |
| --------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Machine Input · 机器输入          | 宿主创建 Actor 时传入的数据。只有上下文初始化表达式可读取机器输入，如 `input.orderId`。                   |
| Context · 上下文                  | 单个 Actor 跨状态共享的数据。转移用 `assign` 更新字段，`ctx.input` 始终读取名为 `input` 的上下文字段。    |
| State Input · 状态输入            | 进入状态时传入的局部参数。例如 `Failed` 用 `input.reason` 读取失败原因，子态不继承，退出后失效。          |
| Typestate · 状态约束              | 状态激活期间共享上下文须满足的类型条件。例如 `Settled` 要求凭据为字符串，`where` 只窄化类型，不写入凭据。 |
| Output · 机器输出                 | 顶层终态返回给调用方的结果。`invoke` 中的 `event.output` 则来自被调用的 Actor。                           |
| Internal Event · 内部事件         | 只由 `raise` 加入机器内部队列的事件。宿主通过 `send` 发送的事件在 `events` 中声明。                       |
| Emitted Event · 对外通知          | `emit` 向监听者发送的通知。它不会进入本机转移队列。                                                       |
| OperationContract · 操作契约      | Actor 的参数、成功值、业务失败类型与可使用的服务。Promise 的拒绝值始终按 `unknown` 处理。                 |
| Service · 服务                    | DSL 使用的逻辑服务名。Effect 入口引用宿主模块提供的服务值，`requires` 列出该操作可用的服务。              |
| ADT · 代数数据类型                | `data` 声明一组具名变体。`Decision.Review("limit")` 的 `_adt` 是 `"Decision"`，`_tag` 是 `"Review"`。     |
| Newtype · 名义包装类型            | `newtype UserId = string` 赋予包装值独立的类型身份。用 `UserId("u1")` 构造。                              |
| Type Alias · 类型别名             | `type` 为已有类型或类型表达式取名。例如 `type Label = string` 仍接受普通字符串。                          |
| Struct · 记录类型                 | `type Offer = { cents: number, memo?: string }` 按字段描述结构，`memo` 可省略。                           |
| Union · 联合类型                  | `type Currency = "CNY" \| "USD"` 允许两种取值之一。`\|` 也能组合具名类型和其他类型表达式。                |
| Option · 查询结果                 | `Option.Some(0)` 表示查到零，`Option.None` 表示查无结果。字段省略和显式 `null` 都不会自动产生 None。      |
| Result · 业务结果                 | `Result.Ok(v)` 表示成功，`Result.Err(e)` 携带业务失败原因。Actor 成功交付任一值都走 `onDone`。            |
| Nominal Error · 名义错误          | `error` 声明赋予错误独立的类型身份。两个包分别声明的 `Timeout` 即使字段相同也不能互换。                   |
| 求值错误                          | 缺少必填载荷、first 零命中或超出步数预算时求值中止，不产生业务结果。                                      |
| 单轮派生事实                      | `facts` 从本轮 context、event 和其他派生项算出，随本次求值结束，不自动进入事实库。                        |
| Evaluation Result · 规范求值结果  | `evaluation.value`。例如 sum 得到 40，collect 保留有序重复值。                                            |
| Rule Contribution · 规则分支贡献  | sum、max 或 count 的非兜底命中。count 各臂均贡献 1，按 ruleId 区分。                                      |
| 事实种子                          | `toReasonerFacts` 从本轮轨迹导出的谓词、参数及来源等数据，由宿主决定是否转换并入库。                      |
| 持久事实                          | FactBase 中独立编号的记录，跨查询存在，直到显式撤回或丢弃实例。当前只驻留内存。                           |
| 查询绑定                          | 一条解中查询变量到 Term 的映射，例如 x 绑定 alice。                                                       |
| Logical Conclusion · 唯一逻辑结论 | 代换后的目标按谓词名、参数结构和值归并。alice 与 bob 各有一个 withdraw 结论。                             |
| Proof Path · 推导证明路径         | 成功推导的证明树。同一结论可直接命中物化事实，也可经规则和前提得出。                                      |
| Base Evidence · 基础证据          | 按物化支持关系递归展开后的基础事实 ID。alice 的三条路径可共享同一个 ID。独立性和融合权重由宿主判断。      |

类型与机器数据示例见[类型声明](DSL-SYNTAX.md#3-类型声明)、[机器输入与输出](DSL-SYNTAX.md#机器输入上下文赋值与终态输出)和[状态输入与约束](DSL-SYNTAX.md#状态输入与-typestate-约束)。推理术语参见[求值语义](SEMANTICS.md)和 [ADR 0004](adr/0004-rule-results-and-evidence.md)。
