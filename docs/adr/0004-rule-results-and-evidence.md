# ADR 0004 规则结果、证明与证据

状态 `Accepted`

关联 TASK-10、TASK-6 和 DRAFT-3。适用于一次规则求值和一次查询。

## 结果和贡献

Evaluation Result 是规则集的规范求值结果。Rule Contribution 是参与 sum、max 或 [count](0013-count-strategy.md) 的每一次非兜底命中。count 的每条贡献值为 1。过去导出 25 和 15 会让查询者误读为两项结论。现在主谓词仅写 arousalDelta(alice, 40)，另写两条 rule_contribution(alice, arousalDelta, ruleId, value)，值分别为 25 和 15。max 未胜出的候选也参与计算。统一谓词便于跨规则查询，避免按规则拼接谓词名、依赖元数据或让调用者选择两套互斥导出模式。保留 fact_ 前缀给派生字段，禁止规则集占用该前缀或 rule_contribution。

first 只写命中结果，collect 按序逐项导出，重复值保留各自来源，空数组无主事实。两者均不发贡献。聚合主结果的 origin 为 statechart:<machine>.<ruleset>，tags 为策略和命中 ID。逐项结果及贡献指向 statechart:<machine>.<ruleId>。ruleId 只在同版本内稳定，长期记录应附版本。ADT 按 tag 和声明顺序的标量载荷展开。当前事实参数只接受字符串、布尔和有限数字。遇到 null、嵌套对象等无法表示的值时整个导出明确抛出 TypeError，调用者仍可读取原始求值轨迹。

first 编写时始终以 _ 兜底，缺失保持警告，无命中时抛错。sum、max、collect 的空结果分别为 0、0、[]。`sum` 可省略冗余的 `_ => 0`。按 [ADR 0010](0010-rule-diagnostics.md)，`max` 缺 `_` 时在声明处警告，尤其要核实负数域的零是否具有业务意义。需要区分无样本和实测值时可保留空轨迹。显式默认值只在无命中时生效，保留 wildcard 轨迹但不产生贡献。max 全负数取其中最大值。count 不接受兜底，无命中时返回 0 和空轨迹。无命中的 sum、max 和 count 仍导出规范结果。

## 结论与证据

Logical Conclusion 以 predicateKey(resolvedGoal) 标识，含参数类型及变量名。Proof Path 是一次成功推导的证明树。query 默认按 conclusion 去重，按唯一结论计 maxSolutions，保留首次发现的证明。需要枚举路径的旧调用者传 dedupe 为 none，此时按路径计数。暂不聚合 proofs 或做最短路径搜索，避免为寻找更短证明改变深度优先搜索的预算。

stopReason 为 exhausted、maxSolutions、maxSteps 或 maxDepth。达到解数即停，探索受到深度限制时仍可搜索其他分支，步数耗尽则停止。truncated 保留原有步数和深度语义。仅在两次搜索均 exhausted 时比较物化前后逻辑答案集合，不承诺顺序或证明相同。

alice 的 insult(f1) 推出 hurt(f3) 再推出 withdraw(f4)，bob 的 withdraw(f2) 独立。物化后四条路径默认产生两个结论。collectProofFactIds 分别看到 f4、f3、f1，Base Evidence 则都是 f1。collectBaseEvidenceIds 沿当前 FactBase 的 derived.supportIds 展开，返回 evidenceIds 和 unresolvedIds，缺失与环路显式标记。物化只记录已保存的支持关系，不能还原所有历史推导。宿主负责证据融合。

## 输入、诊断与迁移

点后允许 type。event 只检查第一层，允许本机参数并集和 type，另在 onError、onDone 分别允许 error、output。禁止同机重名规则集。浏览器、工具与覆盖统计统一使用文档诊断，拒绝无效热替换。

迁移时重命名冲突规则，旧分支消费者改查统一贡献谓词，保留原始 Trace。若导出或查询破坏既有消费且无法同步迁移，先切回上一版适配器与配套消费者，按版本重建种子，避免混用两版事实。查询路径数不兼容时可单独切换 none。用 TASK-6 的原始反例、显式兜底对照和预算测试验证。
