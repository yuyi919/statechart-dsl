# 状态图与推理术语

| 概念                              | 所在上下文与判断方法                                                                                 |
| --------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Machine Input · 机器输入          | 创建 Actor 时传入的数据。机器可在初始化上下文时读取 `input.orderId`。                                |
| Context · 上下文                  | 单个 Actor 跨状态共享的数据。转移上的 `assign` 可更新其中的字段。                                    |
| Output · 机器输出                 | 顶层终态返回给调用方的结果。`invoke` 中的 `event.output` 则来自被调用的 Actor。                      |
| State Input · 状态输入（计划）    | 只在某状态激活期间有效的参数。                                                                       |
| Typestate · 状态约束（计划）      | 约束特定状态下共享数据应满足的条件。写入凭据等更新仍需显式赋值。                                     |
| 单轮派生事实                      | `facts` 从本轮 context、event 和其他派生项算出，随本次求值结束，不自动进入事实库。                   |
| Evaluation Result · 规范求值结果  | `evaluation.value`。例如 sum 得到 40，collect 保留有序重复值。                                       |
| Rule Contribution · 规则分支贡献  | sum 或 max 的非兜底命中。25 和 15 分别有自己的 ruleId。                                              |
| 持久事实                          | FactBase 中独立编号的记录，跨查询存在，直到显式撤回或丢弃实例。当前只驻留内存。                      |
| 查询绑定                          | 一条解中查询变量到 Term 的映射，例如 x 绑定 alice。                                                  |
| Logical Conclusion · 唯一逻辑结论 | 代换后的目标按谓词名、参数结构和值归并。alice 与 bob 各有一个 withdraw 结论。                        |
| Proof Path · 推导证明路径         | 成功推导的证明树。同一结论可直接命中物化事实，也可经规则和前提得出。                                 |
| Base Evidence · 基础证据          | 按物化支持关系递归展开后的基础事实 ID。alice 的三条路径可共享同一个 ID。独立性和融合权重由宿主判断。 |

参见[求值语义](SEMANTICS.md)和 [ADR 0004](adr/0004-rule-results-and-evidence.md)。
