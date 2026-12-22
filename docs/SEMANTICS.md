# 从输入到查询

1. 浏览器先解析、链接、校验。lexer 和 parser 的错误已经进入 Langium 文档诊断。对外行列从 1 开始，结束列指向末字符之后的位置。无效更新保留当前 bundle 和版本，成功更新可回滚。事件路径按本机事件参数并集校验，不能保证本次事件携带该参数。
2. 本轮 facts 按依赖顺序计算，环为错误。条件按声明顺序匹配。first 取首项，collect 保留重复项，sum 累加，max 在实际命中值中取最大。无命中默认值及警告详见[语法手册](dsl-syntax.md)。显式兜底在轨迹中可见。
3. `toReasonerFacts` 返回待转换的种子。sum 的 25 和 15 对应一条 40 和两条贡献，max 也保留未胜出的贡献。无命中时 sum 依然导出 0。collect 空数组没有主事实。不可表示的值抛出 TypeError，保留求值轨迹。
4. 宿主决定何时将标量转换为 Term 并断言。事实库不自动同步规则版本。物化后 alice 的三条 withdraw 路径与 bob 的一条路径默认产生两个结论。`dedupe: "none"` 逐路径返回。在两次 `stopReason` 都是 `exhausted` 时比较答案集合。主证明取首次发现者。
5. `collectProofFactIds` 提取证明叶节点，`collectBaseEvidenceIds` 要使用同一事实库。缺失与环路见 `unresolvedIds`。撤回不自动清除下游物化结果。

[ADR 0004](adr/0004-rule-results-and-evidence.md) 已裁定 TASK-6.3 与 TASK-6.4。跨版本证据身份、增量撤回和宿主融合仍待 DRAFT-3 讨论。最短证明和枚举所有历史支持组合不在本版契约内。
