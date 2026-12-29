# ADR 0016 · 可选值传播与分支内收窄

状态 `Accepted`

> 拼法更新见 [ADR 0024](0024-pattern-if.md)。模式守卫已改用 `if`，状态类型精化仍用 `where`。

## 动机

[盲测](../discussions/2026-12-24-syntax-blind-trial.md)暴露了方向相反的两处偏差。DRAFT-14 中，`facts { label = event.row.memo }` 把 `memo?: string` 交给 `show(text: string)` 时校验通过，生成代码在 Pure 报 TS2345、在 Effect 报 TS2322，运行时可能传入 `undefined`。DRAFT-15 中，Q16 已用 `memo is string` 检查本臂的绑定，校验仍拒绝 `Reviewing(cents, memo)`。两处都需要区分值来自哪里、何时求值、到使用点已经证明了什么。

## 兼容性与决定

匹配任何规则臂之前，运行时会先计算所有 `facts`。`A(n: number)` 和 `B` 共用 `boxed = Count(event.n)` 时，即使只有 `event.type == "A"` 的臂读取 `boxed.value`，在 `B` 上也已经调用了 `Count(undefined)`。基线 `60e6bb1` 对这个带保护的变体零诊断，双入口严格编译报 TS2345。只需要数值时，可先保存 `raw = event.n`，只在受保护的分支使用 `facts.raw`。现有[构造后转取用例](../../packages/statechart-compiler/tests/missing-event-field.test.ts)也涉及这一点，要保留对规则结果本身的独立测试。

[Stable](../../packages/statechart-compiler/tests/guard-actor.test.ts) 是更严格的兼容性反例。唯一的业务事件 `GO(ok: boolean)` 保证了公开的 `raw: boolean` 和 `boxed: Flag`。但 `after 50ms [ruleset later]` 只传 `event.type`，`later` 不读 `boxed` 也会先计算 `Flag(event.ok)`。[现有消费方](../../packages/statechart-compiler/tests/guard-consumer.mts.txt)的严格编译和两端 Actor 均通过。本次收紧要求迁移这个原本合法的模型。

- **生命周期触发的必填构造也报 Error。** 业务事件缺字段时定位到构造实参。仅生命周期触发器造成缺值时定位到规则引用，说明具体事实及缺失路径。保留 [ADR 0012](0012-guard-composition.md) 的私有事件适配和公开签名。对 `Stable`，显式写 `raw = event.type == "GO" and event.ok`、`boxed = Flag(facts.raw)`，超时取 `false`。原消费方无需改动。该默认值仅适合此模型。
- `choice` 按可能抵达的触发事件合并事实类型，包括初态、连续路由、并行区域和历史恢复。并行瞬时分支若可能同时被记录，保守计入恢复事件。保留参数化父态的无目标转移不会重跑初态。生命周期事件只向规则暴露 `event.type`，避免调用结果与业务事件的同名 `output` 或 `error` 混用。
- **否决豁免未被生命周期规则读取的构造。** 这样虽能保留原 `Stable`，私有求值仍可能构造出载荷非法的值。判断是否读取还需追踪间接依赖和对整个 `facts` 的匹配。
- 不采用自动补默认值、把事实改成按需计算或在入口统一断言非空。前两者会改变业务值、轨迹或求值顺序，后者可能让不读该值的超时守卫直接抛错。

## 两步契约

1. **TASK-72 承接 DRAFT-14，先保留缺值来源。** 记录的 `?`、显式 `| undefined` 及可选中间路径通过类型别名、嵌套投影和事实转取继续传播。仅因其他事件缺字段而产生的缺值，可由实际触发事件排除，不能顺带消去记录自身的可选性。动作、状态、宿主守卫、构造等必填实参在求值处仍可能缺值就报 Error。允许接收 `undefined` 的槽位、受保护的读取和纯转取继续合法。保留 [ADR 0010](0010-rule-diagnostics.md) 的多事件结果警告及规则结果的惰性必填检查，未选中的右值及其构造实参不提前求值。
2. **TASK-73 承接 DRAFT-15，再认可本臂证明。** `ruleset` 的 `is … where`、两种 `match` 和 `choice` 只沿顶层 `and` 从左到右接受确定为真的类型或模式证明。它只作用于同一绑定的后续合取项、同臂实参和右值。括号保留分组，`or` 和 `not` 内部的证明不外传，同名遮蔽、换臂和重新读取源路径都不继承证明。嵌套模式不导出新名字，状态进入约束和穷尽性规则不变。Pure / Effect 对同一次捕获的局部值生成 TS 能识别的控制流，不重复读取，不靠 `as any` 或非空断言。

**自有键和标签的证明边界。** `{ memo: string } | { process: number }` 的第二种记录可以携带额外的 `memo: undefined`。`unknown` 也能携带正确的 `data` 标签和错误的载荷。直接解构和新增的 `where` 检查都不能单凭这些信息把载荷交给必填参数。应当捕获载荷并显式检查，如 `{ item: { memo } } where memo is string`。保留已声明的名义类型载荷和 `error` 的运行时校验。把所有包含结构记录的联合都当成 `unknown` 会误拒 [RiskOrderFlow](../../examples/models/basics/risk-order.sc) 的 `RiskLevel.Medium(reason)`，不采纳。

不把可选字段自动转换为 `null` 或 `Option`。沿用 [ADR 0008](0008-reserved-names.md) 的词法、无分隔符声明和内建名保护。无需改文法、TextMate 或扩展高亮。混合守卫 DRAFT-13 不在本案内。

## 验证与回滚

在 `60e6bb1` 上单独取出 `Stable`，分别用 `validate --json`、`emit-pkg --effect` 和 `tsc --strict` 检查两版。两版均零诊断，`GO(true)`、`GO(false)` 和超时分别到达 `Ready`、`Report`、`Elapsed`。迁移后超时轨迹中的 `boxed.value` 从 `undefined` 变为 `false`，处理业务事件时每次计算事实只读取一次 `ok`。

实施时分别提交两步，核对 CLI / LSP 诊断位置、浏览器零 `eval` 与生成规则的值、轨迹及失败时机，运行真实双入口 Actor。同步手册、描述符、系统提示词和 `skills/stateclause/`。每步运行 `pnpm run build:packages`、专项测试、`pnpm run verify` 和 `node scripts/check-generated.mjs`。

Q16 保持 `Offer = { cents: number, memo?: string }` 和必填 `show(text: string)`。`{ cents, memo } where cents > 0 and memo is string => Reviewing(cents, memo)` 中，缺少自有键时模式失败，显式 `undefined` 时模式成功但类型条件失败，正金额配空串或普通字符串都应显示。零或负金额不得显示。显式 `undefined` 用宿主对象验证。若合法公开签名变宽、短路与轨迹改变，或 DSL 放行但严格 TS 拒绝，回退对应步骤并保留反例。
