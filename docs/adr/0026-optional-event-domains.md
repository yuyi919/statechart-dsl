# ADR 0026 · 显式可选事件域与规则表模式臂

状态 `Accepted` · TASK-117 · [联审 #9](https://github.com/yuyi919/stateclause/issues/9)

## 动机与取舍

同一张决策表可能在提交时收到业务事件，在超时时只收到“没有业务事件”。沿用 [ADR 0022](0022-rule-event-domains.md) 的无事件表与必选域，另允许显式传入已有的 `Option`。[ADR 0025](0025-ruleset-inputs-and-results.md) 的单一业务参数仍在事件槽之后。无需证明有生命周期调用点。

拒绝 `A | null`、`A?`、嵌套包装、从调用点推断和自动包装。省略输入不能触发缺席分支。拒绝平台触发器标签进入 IR，也不在全局开放无前缀构造器。

## 表头决定臂的文法

```text
ruleset retry(event: Option<GO | AGAIN>, limit: number) {
  Some(event) if event.attempt < limit => true
  | Some(_) => false
  | None => false
}
```

- `facts` 和 `ruleset` 的事件槽只接受本机事件名联合或包一层 `Option<…>`。`Option` 保持上下文词，`event: Option` 仍能引用名为 Option 的事件。Langium 由表头向臂传布尔参数，复用 `Pattern` 与 `if`。不改无分隔符声明、保留字、类型保护或普通规则中 `Some(x)` 的调用含义。
- 仅可选表的臂首允许 `Some(pattern)` 与裸 `None`。前者恰有一个位置模式，支持记录、已有嵌套模式及 `if`。`Some(event)` 在本臂守卫和结果里把 `event` 绑定到内部业务事件，遮蔽同名外层槽。其他位置的外层 `event` 仍是 Option。嵌套构造器沿用原限定名。
- `Some(event) if event.type == "A"` 只筛选事件名。匹配绑定遵守 [ADR 0016](0016-optional-value-narrowing.md) 的局部证明规则，不能凭名字借用外层必选事件槽的路径校验。比较标签不收窄绑定的联合字段。读取专有字段用 `Some({ amount }) if amount is number => amount`，若还要限定事件名，见[联合记录的写法](../DSL-SYNTAX.md#显式可选事件域)。
- 五种策略都要求恰好一个独立无条件 `None`。拒绝顶层 `_`、裸绑定、条件表达式、`None if …` 和重复缺席臂。`first` 还须有无条件 `Some(_)` 或 `Some(名字)` 覆盖有值输入，守卫表和 `choice` 以此代替普通表的 `_`。穷尽检查不猜测任意守卫恒真。
- 臂按源码顺序编号。`Some(_)` 是有值模式，多命中策略中会和其他成功臂一起贡献。`None` 只在明确缺席时贡献一次，`count` 也计 1。想让缺席贡献 0 可用 `sum` 写 `None => 0`。有值但无命中时沿用空数组或数值 0，`max` 仍提示空命中风险。保留 `ruleId`、绑定、`matchedArms` 和事实投影。

## 调用、事实与机外输入

- 机内显式传 `retry(Option.Some(event), 3)` 或 `retry(Option.None, 3)`。前者要求全部可达触发都有当前业务事件且在域内，后者显式选择缺席，任何触发均可传。拒绝裸事件、任意包装表达式或缺参。IR 保存域形态和调用选择，顶层模式降为既有 `is Option.Some(…)` / `is Option.None` 匹配。
- `facts(event: Option<A | B>)` 在块内使用完整 `event is Option.Some(e) if …`。无域事实共享。其他事实只给同形且消费域为其子集的表或事实。外层路由分支仍按实际触发读取普通事实，不能借用表内的包装或绑定。独立事实请求按当前输入投影，显式 None 只激活公共和可公开的可选块。
- 机外 `event` 仍用原始事件或现有 ADT 值 `{_adt:"Option", _tag:"Some", value:{type:"GO",…}}`、`{_adt:"Option", _tag:"None"}`。自有 `type` 标识原始事件，不探查其额外字段。None 不带 `value`。公开域取公开事件交集，纯内部表与块不借 None 暴露。
- 单表缺事件、形态或标签不符、坏载荷均为 `RuleInputError`。批量先分派，省略事件跳过全部事件表，合法但不同形或域外跳过相应表，None 激活可选表。未知、私有、畸形标签及命中后坏载荷使报告失败，不发布部分结果。保留无事件表、跳过前不读载荷或业务参数、验证与计算单读、每个消费者独立证据的约定。

## 验收与回退

基线 `e50574a` 的 46 个模型、889 个引用及 2 条原有警告用于对照。内存文法与生成器验证普通调用、同名事件、嵌套模式及计数分臂。对比 CLI、浏览器零 `eval`、Pure / Effect 生成和真实 Actor，同步 LSP、TextMate、VS Code、手册、示例、描述符、提示词和独立 Skill。若出现旧模型改义、缺席误命中或跨域泄漏，保留反例并退回显式拆表。
