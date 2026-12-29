# ADR 0022 · 规则的事件输入域

状态 `Accepted` · [联审 #9](https://github.com/yuyi919/stateclause/issues/9) · TASK-112

本决策细化 [ADR 0021](0021-pure-predicates.md) 二期，取代其中的 `event.VOTE` 写法。[基线盘点](../discussions/2026-12-28-rule-event-domains.md)发现，配置版狼人杀的 `verdict` 本应只接受 `REPORT`，机外却可用 `VOTE` 加一份统计数据判胜。25 张依赖事件的表中有 13 张没有机内调用点，无法从调用反推契约。

## 声明与调用

```text
facts { limit = ctx.limit }
facts(event: SUBMIT | RETRY) { over = event.amount > facts.limit }
ruleset needsReview(event: SUBMIT) -> boolean {
  facts.over => true
  _ => false
}
on SUBMIT [ruleset needsReview(event)] -> Manual
```

- `event:` 是固定的事件契约槽位，位于 `facts` 或表名之后、`strategy` 之前。非空、无重复的事件名联合只引用本机公开或内部事件，和 `type SUBMIT` 无关。`emitted` 不能作输入。`event` 仍可作普通标识符。IR 在表与事实上记录事件名集合，不把事件冒充普通类型。无槽位表示不依赖事件，禁止直接或间接捕获。
- `[ruleset r(event)]`、`on A -> match r(event)`、`choice C { match r(event) { … } }` 只传未被遮蔽的当前业务事件，无事件表仍写 `r`。检查 **实际可达触发 ⊆ 表域 ⊆ 所引用的事实域**，无事件消费者只能读公共事实。按声明检查整张表，短路不能越域。联合专有字段须证明标签，记录自身的可选性仍遵守 [ADR 0016](0016-optional-value-narrowing.md)。
- 选择器外层分支独立按实际触发检查，含 `where`、目标实参、赋值和动作。共享转移、连续路由、历史与并行进入保留全部来源，包括初始进入、定时、完成、失败等非业务触发。机内不跳过。`raise CHECK` 以 CHECK 自身判定。共享 `on A | B` 依旧展开为单事件边，整包 `facts` 的可见键须同时覆盖 A 与 B。只覆盖 A 的块不进入共享分支，即使本次收到 A。
- 保持声明式结构。[TASK-114](0025-ruleset-inputs-and-results.md) 最多再加 **一个** 有类型的自由业务参数，多字段用具名类型或记录。二期不放开业务传参、返回推断或表间嵌套，也不改变 `predicate` 的类型空间。

## 快照与机外接口

同机多块 `facts` 共享名字空间和拓扑序，重名、环、跨域引用均报错。先分派再预计算。无事件表只激活公共事实，域 D 的表额外激活满足 D ⊆ F 的事实块 F。分支需要事件事实时按实际触发补足，复用同次快照。一次批量取激活集合的并集，每项只算一次，保留块内未读取项的求值错误。按消费者投影整包 `facts`，单表与批量中该表的证据和预算一致。独立 `computeFacts` / `evaluateFacts` 按当前标签选择块，省略事件只算公共块。守卫叶子之间不缓存。

| 入口                                                    | 行为                                                                                                                                                                 |
| ------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `evalRule_<name>`、`…WithTrace`、实时 `evaluateRuleset` | 保留直接值或轨迹。无事件表可只传 `{ context }`。机外事件域收窄为公开交集。缺事件、域外或坏载荷抛 `RuleInputError`，含规则、期望、实际和路径，绝不进入 `_`。          |
| `reportRule_<name>`、实时 `reportRuleset`、CLI 单表     | 结构化报告，单表输入错误为 `ok: false`，CLI 非零退出。布尔直接值不换成始终为真的报告对象。                                                                           |
| `evaluateAll`、CLI 批量                                 | `{ ok, results, skipped }`。省略事件或合法标签域外时跳过相应事件表，记录原因和期望标签，不读其载荷，不产生轨迹、贡献或推理事实。全跳过不算事实。独立事实请求仍可用。 |

未知、私有或畸形标签是错误。按标签分派后只验证命中所需的声明载荷，检查必填自有键、嵌套类型及有限数，不遍历额外字段或深查 `unknown`。验证与求值复用已读字段。开放记录联合按任一成员验真，保留其他成员声明的自有键供模式按需读取，不能因成员顺序改变匹配结果。失败不发布部分结果。算术错误保留原定位。机内沿用守卫短路、按到达顺序读取，不能在 Actor 入口抢先扫描整个载荷。

## 生命周期与联审取舍

采用方案甲。将依赖业务事件的逻辑与无事件表拆开，或把可用值显式传给纯谓词。保留 `onDone -> match event.output`、宿主守卫及其合法参数。退役 Stable 等夹具在规则中识别 XState 私有标签的行为。拒绝 `trigger.Lifecycle` 和后端标签进入规则 IR，以便同一模型面向独立 TS、Rust 或 Python。

采纳 [Kimi](https://github.com/yuyi919/stateclause/issues/9#issuecomment-8171956622) 的显式传值、投影与单读要求，以及 [M4](https://github.com/yuyi919/stateclause/issues/9#issuecomment-8172847298) 对绑定身份、全路由和缺席分支的约束。事件域只保留两种形式。`Event` 在这里指本机事件名或联合，如 `A | B`，并非新增关键字。

- **TASK-112** 只实现必有业务事件的 `event: A | B` 和不依赖事件的无槽位形式。`A | null`、`Event?` 及任意泛化类型均不采纳。普通业务类型的可空语义不变。
- **TASK-117** 单独处理显式 `event: Option<A | B>`。沿用已有 `Option` 与通用 `Pattern`，仅在这一域的规则臂顶层区分 `Some(pattern)` 与 `None`，如 `Some(event) => …`、`Some({ … }) => …`。不自动包装，不把省略当 `None`，不要求存在生命周期调用点。当前不开放可选域。
- 可选域须有独立且无条件的 `None` 臂，顶层禁止 `_` 及裸绑定兜底。`Some(_)` 只能匹配有值，内部仍按通用模式检查。对缺失、带条件的伪兜底及其他可绕过缺席处理的写法静态报错。现行文法把 `Some(event)` 解析为普通调用，`ruleEvent` 又依赖绑定身份，且实测 `Option.None` 可误走 `_ => true`。增量实施前须验证消歧、遮蔽、穷尽与机外编码。

迁移时在漏声明、漏传和域不相容处给出定位诊断，禁止自动放宽域。用代表性示例、CLI、零 `eval`、双入口严格类型和真实 Actor 核对。合法输入的值、`ruleId`、`matchedArms`、短路或私有隔离如出现未约定变化，先保留反例再修订。
