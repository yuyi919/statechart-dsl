# ADR 0007 · 内建 Option、Result 与名义错误

状态 `Accepted`

TASK-41 以 `147903f` 为基线确定语言契约。TASK-42～46 负责实现与验证。TASK-52 更新了失败子句与 Effect Actor 默认失败类型。关于同名声明的兼容约定已由 [ADR 0008](0008-reserved-names.md) 替代。

## 背景与约束

支付查询可能没有记录，支付本身可能被拒绝，求值也可能因输入缺失而中止。调用者需要知道是否得到结论、能否继续匹配，以及是否有可追踪的业务原因。沿用 [ADR 0004](0004-rule-results-and-evidence.md) 的规则结果与证据、[ADR 0005](0005-module-binding.md) 的模块与 Actor 边界和 [ADR 0006](0006-checkout-generation.md) 的双目标验收方法。

## 候选与取舍

用空值兼表字段缺省和查询落空会丢失信息。把拒付抛成异常会让普通规则分支无法匹配它。直接复用 Effect 容器会让纯包依赖宿主库。选择两个结构化纯值容器，业务错误单独保留声明身份。代价是调用者显式构造、解构，并在宿主边界自行适配。

## 决策与非目标

### 缺省、空值与结果

| 约定                             | 正例                                                       | 反例                                        |
| -------------------------------- | ---------------------------------------------------------- | ------------------------------------------- |
| 记录 `{ field?: string }`        | 可以省略 `field`                                           | 不因此接受 `null`                           |
| 记录 `{ field: string \| null }` | 必须提供字段，可填 `null`                                  | 省略字段不等价于填空值                      |
| `Option<string>`                 | 查到空串返回 `Option.Some("")`，查无记录返回 `Option.None` | 裸空串、`null` 和缺字段都不会自动包装       |
| `Result<string, Timeout>`        | 返回 `Result.Ok("paid")` 或 `Result.Err(Timeout())`        | 裸 `"paid"` 和 `Timeout()` 均不符合返回类型 |
| 执行失败                         | 缺必填值时向调用者报告求值错误                             | 不补造 `Option.None` 或 `Result.Err`        |

各层禁止隐式转换。例如事件有 `A(n: number)` 和 `B`，收到 B 时，命中臂直接向 `number` 返回 `event.n`，或向 `Option<number>` 返回 `Option.Some(event.n)`，都应抛出缺值的 `TypeError`。即使外层允许缺值，内层仍按参数自己的类型检查。改成 `Option<number | undefined>`，同一构造保留自有字段 `value: undefined`。别名展开后同样处理，`Ok`、`Err` 和错误载荷也遵守此规则。静态少传参数如 `Option.Some()` 则在编译期报错。

### 类型、名称与值

只开放尖括号 `Option<T>`、`Result<T, E>`，支持别名、联合、嵌套、数组与 `Promise<Result<T, E>>` 等组合。检查元数与载荷类型，不能退化为 `any`。仅按使用导出内建类型与构造器。首版不提供用户自定义泛型、裸写内建构造器（如 `Some(x)`）或 Effect 容器互转函数。

| 全限定构造       | 运行时值                                     |
| ---------------- | -------------------------------------------- |
| `Option.Some(x)` | `{ _adt: "Option", _tag: "Some", value: x }` |
| `Option.None`    | `{ _adt: "Option", _tag: "None" }`           |
| `Result.Ok(v)`   | `{ _adt: "Result", _tag: "Ok", value: v }`   |
| `Result.Err(e)`  | `{ _adt: "Result", _tag: "Err", error: e }`  |

两个判别字段共同确定变体。窄化后才能访问变体专属字段。容器无私有品牌，两份独立生成包的 `Option<string>` 可互传。载荷也须兼容，分别声明的同名 `Timeout` 具有不同品牌，因而两包的 `Result<string, Timeout>` 不可互传。

原决策允许用户声明优先，仅在使用内建泛型或 `fails` 时报告冲突。[ADR 0008](0008-reserved-names.md) 改为在声明处拒绝覆盖任何内建类型。旧模型可将自定义的 `Result` 更名为 `PaymentResult`，同步修改指向它的引用，保留自定义变体和品牌。

### 名义错误与模式

```sc
error PaymentDeclined(reason: string)
error Timeout
type PaymentError = PaymentDeclined | Timeout
```

`TypeDeclIR.kind` 增加独立的 `error`。生成类型具有编译期私有品牌，运行时仅含字面量 `_tag` 和声明载荷。例如 `PaymentDeclined("limit")` 产生 `{ _tag: "PaymentDeclined", reason: "limit" }`，`Timeout()` 产生 `{ _tag: "Timeout" }`，均无 `_adt`。拒绝声明 `_tag`、`_adt` 或重复字段，保留 `event.error`、`ctx.error` 和普通 `error` 字段。严格 `.is()` 检查自有标签与载荷，拒绝错标签、带 `_adt` 的同标签伪装、缺失或仅继承的必填字段及类型不符的载荷。品牌不提供运行时来源证明。

模块顶层错误类型及构造器可公开使用。机内错误仅供内部使用。Actor 的 `fails`、Machine 的 `output` 等公开契约直接引用私有错误，或经别名、联合、容器嵌套泄漏，都应静态报错并提示将声明提升到模块顶层。

对 `Result<string, PaymentError>`，以下三个位置模式合起来穷尽取值。

- `Result.Ok(id)` 绑定字符串。
- `Result.Err(PaymentDeclined(reason))` 绑定字符串原因。
- `Result.Err(Timeout())` 只匹配超时。无参构造和位置模式均须写括号，`Result.Err(Timeout)` 会把任意错误绑定到变量 `Timeout`。按 [ADR 0010](0010-rule-diagnostics.md)，与可见零参错误同名的绑定未读取时报错，读取时警告并建议改名。

位置和具名嵌套均递归检查。事件 `match` 和纯路由 `choice` 共享覆盖判据，选择器每次决策只求值一次。`PaymentDeclined("limit")` 仅覆盖一种原因，后续通用拒付分支合法。`is` 只做匹配，成功绑定不泄漏到失败路径。

### 规则与 Actor

```sc
ruleset pay strategy first -> string fails PaymentError {
  | ctx.blocked => Result.Err(PaymentDeclined("limit"))
  | ctx.expired => Result.Err(Timeout())
  | _ => Result.Ok("paid")
}
```

假设两个条件均为布尔值。省略 `strategy first` 语义相同。将签名改成 `ruleset pay -> Result<string, PaymentError>`，除源码位置外应得到等价 IR、求值与追踪。校验器、outline、浏览器及生成器从同一有效返回类型工作，沿用 `RulesetIR.returnType` 的命名泛型。每一臂都须返回该类型，可直接用已正确标型的表达式。禁止隐式 Ok 或猜测嵌套 Result 的层级。

`sum`、`max`、`collect` 带 `fails E` 均报静态错误。显式 `strategy collect -> Result<T, E>` 仍逐项收集，保留顺序和重复值。first 缺 `_` 保持 Warning，作为 choice 选择器则必须有兜底。删去示例兜底且两个条件均为假时零命中，或执行中超出步数预算，均沿用原求值错误。显式 Err 则是正常结果。

旧的 `failure E` 子句报错并提示改用 `fails E`。只在 Actor 和规则集的签名中识别失败子句，保留 `failure`、`fails` 作为标识符。`first` 未声明 `fails` 时直接返回声明的类型。Effect Actor 省略 `fails` 时 `E = never`，避免实现无意引入业务失败。需要任意业务失败时显式声明 `fails unknown`。`requires` 独立限制服务，省略时 `R = never`。

规则返回 Err 不触发 Actor 的 `onError`。Actor 若成功交付 Result，包括 Err，走 `onDone`。Pure 的 Promise 拒绝走 `onError`，`event.error` 为 `unknown`。Effect Actor 的业务失败、缺陷和自中断经 `EffectFailure<E>` 进入 `onError`，保留原始 Cause。即使 `E = never`，后两种情况仍可能发生。父机取消调用时执行清理，不补发完成或错误事件。宿主可用纯错误执行 `Effect.fail` 和 `Effect.catchTag`，不承诺直接 `yield* error`。

## 可重复证据

基线的 [module.test.ts](../../packages/statechart-compiler/tests/module.test.ts) 已有自定义 Result 用例（后来按 ADR 0008 改名为 Outcome），[seed-export.test.ts](../../packages/statechart-compiler/tests/seed-export.test.ts) 已覆盖标量展开和非法事实参数。以下为后续验收要求，尚未在本决策中验证新功能。

1. 在 Linux、Node 26、pnpm 12 干净检出运行 `pnpm install --frozen-lockfile`、`pnpm run verify` 和 `node scripts/check-generated.mjs`。用上述正反例核对 CLI、LSP、outline 的诊断与类型，v5 回归旧语法并明确诊断不支持的特性。
2. 在 [规则差分测试](../../packages/statechart-compiler/tests/rule-differential.test.ts) 对照浏览器解释器与 AOT 的绑定、值、追踪、缺值和预算错误。向 `toReasonerFacts` 导出 `Result.Err(Timeout())` 时载荷是嵌套对象，整个导出须抛 `TypeError`，原始轨迹仍可读，禁止自动扁平化。
3. 依次运行 `node scripts/smoke-emit-pkg.mjs` 和 `node scripts/smoke-effect-pkg.mjs`。用两份独立安装包验证结构兼容和品牌拒绝，检查根入口及 `./rules` 的 JS 和声明均隔离 Effect 与宿主服务，`./rules` 另隔离 XState。用真实 Pure、Effect Actor 对照成功、拒付、拒绝与 Cause 轨迹，核对 match、choice 的单次求值。

## 回滚与复查条件

旧名称解析或品牌改变、跨端结果分歧、求值异常被包装、私有类型或宿主依赖泄漏时停止切换。保存最小模型、输入和两端轨迹，恢复此前兼容的编译器、模型与生成包，重新生成并复测旧用例。仅旧语法模型可按 ADR 0005 回退 v5。引入用户泛型、Effect 互转、嵌套事实协议或升级宿主依赖时复查名称、表示及边界测试。
