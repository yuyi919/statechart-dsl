# StateClause (`.sc`) 语法与使用手册

`.sc` 是本仓库的轻量状态图与规则脚本语言：用来描述**类型、纯谓词（`predicate`）、单轮派生事实（`facts`）、多策略规则表（`ruleset`）和状态机流转**。既可编译为 XState v6 TypeScript 代码，也可在浏览器里零 `eval` 实时校验与热替换。

## 1. 1 分钟上手：最小完整样例

```sc
// 单行注释用 //，多行注释用 /* ... */
data Mood {
  Calm
  Happy(reason: string)
  Upset(reason: string, level: number)
}

machine Greeting {
  context {
    trust: number = 50
  }

  events {
    MSG(kind: string, intensity: number)
    RESET
  }

  actions {
    logMood(note: string)
  }

  predicate strong(n: number) { n >= 70 }

  facts(event: MSG | RESET) {
    isStrong = event.type == "MSG" and strong(event.intensity)
    isNice   = event.kind == "praise"
    isHurt   = event.kind == "insult" and facts.isStrong
  }

  ruleset scoreDelta(event: MSG | RESET) strategy sum -> number {
    | facts.isHurt => (event.intensity - 70) * 0.5
    | facts.isNice => -10
  }

  ruleset moodTags(event: MSG | RESET) strategy collect -> string[] {
    | facts.isHurt => "hurt"
    | facts.isNice => "nice"
    | _ => "neutral"
  }

  ruleset pickMood(event: MSG) -> Mood {
    | facts.isHurt => Mood.Upset("harsh_words", event.intensity)
    | facts.isNice => Mood.Happy("kind_words")
    | _ => Mood.Calm
  }

  initial idle

  state idle {
    on MSG -> match pickMood(event) {
      | Mood.Calm             => idle
      | Mood.Happy(reason)    => warm / logMood(reason)
      | Mood.Upset(reason, _) => defensive / logMood(reason)
    }
  }

  state warm {
    entry logMood("enter_warm")
    on RESET -> idle
  }

  state defensive {
    on RESET -> idle
  }
}
```

阅读顺序：**先定义类型（`data` / `newtype` / `type`）→ 声明输入与动作 → 用 `facts` 算中间特征 → 用 `ruleset` 产出打分或结论 → 用 `state` + `on ... -> match` 控制流转。**

收到 `MSG` 且 `kind` 为 `"insult"`、`intensity` 为 80 时，`scoreDelta` 得到 `(80 - 70) * 0.5 = 5`。收到 `RESET` 时两臂都不命中，返回 0，跳过算术。

浏览器规则解释器和 CLI `eval` 只计算规则，不执行转移。宿主可用 `rulesGreeting.evalRule_scoreDelta(input)` 读取结果，或用 `rulesGreeting.evalRule_scoreDeltaWithTrace(input)` 查看命中记录。浏览器中可用 `bundle.evaluateAll(input)`。在 XState v6 机器里，用转移上的 `assign` 更新上下文。

## 2. 词法与基础规则速查

| 语法项        | 规则                                                                                                   |
| ------------- | ------------------------------------------------------------------------------------------------------ |
| 注释          | 支持 `// 单行注释` 与 `/* 多行注释 */`（**不支持 `#`**）                                               |
| 字符串        | 支持双引号 `"..."` 和单引号 `'...'`，支持 `\` 转义                                                     |
| 数字          | 整数或小数，可带负号，如 `-10`、`0`、`0.5`、`-1.25`。小数点两侧须有数字，不支持指数写法或数字分隔符    |
| 布尔与空值    | `true`、`false`、`null`                                                                                |
| 分支竖线 `\|` | `ruleset` 从第二臂起须在条件前写 `\|`，首臂与兜底 `_` 前可省。`match` 和 `choice` 的每一臂都可省       |
| 分隔符与结尾  | 语句间靠空白或换行分隔，**不允许分号**。Struct 字段 `{ a: number, b?: string }` 用逗号分隔，允许尾逗号 |
| 数组类型      | 推荐用 `string[]`、`number[][]` 等后缀写法，适用于 `actions`、`events` 参数和 `ruleset` 返回类型       |

[ADR 0008](adr/0008-reserved-names.md) 列出了现行保留字、上下文关键字和限定路径的例外。`strategy`、`first`、`collect`、`sum`、`max`、`count` 和 `if` 可以用作名称。下例的 `max` 是规则集名，`strategy first` 指定取首次命中，`ctx.first` 读取同名字段。`type` 和 `facts` 仍是保留字，可按原有路径规则写 `event.type`、`facts.ready`。

```sc
machine Stats {
  context { first: number = 1 }
  actions { log first }
  ruleset max strategy first -> number { _ => ctx.first }
}
```

`fails` 是上下文关键字。`failure` 和 `fails` 都可作标识符，例如 `actors { failure: string fails: boolean }` 声明两个 Actor。旧版 Actor 与规则集的 `failure E` 子句会报错，只将子句改写为 `fails E`，保留同名标识符和 `requires`。

### 数值表达式

用有限的 `number` 做 IEEE 754 双精度运算。`-0` 归一为 `0`。不把字符串或缺失值转换为数字，不支持字符串拼接或三元表达式。

- **优先级**从高到低为一元负号、乘除 `* /`、加减 `+ -`、比较或 `is`、`not` 或 `!`、`and`、`or`。同级二元算术左结合，`8 / 4 / 2` 得 1。可写 `-ctx.n`、`-(ctx.n + 1)`。`ctx.n--1` 表示 `ctx.n - (-1)`。
- **运行时**可在 `facts`、规则条件、分支 `if`、规则右值、`assign` 右值、转移目标实参、调用实参和终态 `output` 中计算。普通值位置只允许对数值分组，不能写 `assign { ready = (ctx.n > 0) }`。条件仍可用括号组合布尔表达式。
- **守卫与转移**。宿主守卫可接收数值实参，如 `[guard ok(1 / 2)]`，方括号内不能直接写比较式。`-> Review(ctx.total / 2) / log, audit(ctx.total)` 中第一个 `/` 是除法，第二个引出动作列表。多动作用逗号分隔。`//` 和 `/* ... */` 仍是注释。
- **静态位置**。数值字面量类型和数值模式都可写 `-0.5`，不能写算式。`initial` 实参和 `context` 默认值允许带负号的数字字面量，禁止算术与数值分组，嵌套的构造参数也一样。例如可写 `initial Start(-0.5)`，不能写 `initial Start(1 / 2)` 或 `context { x: Option<number> = Option.Some((1)) }`。
- **选择器与时长**。需要按计算结果分流时，先用规则集返回结果，再用 `match` 选择该规则集。固定时长只接受无符号整数紧跟 `ms`、`s`、`m` 或 `h`。半秒写 `500ms`，不能写 `0.5s`。一千写 `1000`，不能写 `1_000`。

非有限字面量和静态可确定的零除数（如 `1 / (2 - 2)`）会报错。动态除法可先检查分母，如 `ctx.units > 0 => ctx.total / ctx.units`。求值时逐步检查操作数、结果与聚合值，溢出立即中止。详见[有限数与求值错误](SEMANTICS.md#有限数与求值错误)。

## 3. 类型声明

文件顶层的类型声明和 `services` 块须写在第一台 `machine` 之前。类型也可以在 `machine` 内部声明。

下表将[类型术语](GLOSSARY.md)对应到源码写法。Struct 和 Union 都用 `type` 取别名，具体称呼取决于等号右侧的形状。`type Label = string` 是普通别名，仍可直接传入字符串。`type TagList = (string | number)[]` 是数组别名，元素类型是 Union。

| 语法                                                  | 用途与注意点                                                                                         |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `data Decision { Approve Review(reason: string) }`    | **ADT**（代数数据类型）。变体可无参或带具名字段，运行时用 `_adt` 和 `_tag` 标识类型及变体            |
| `newtype UserId = string`                             | **Newtype**（名义包装类型）。用 `UserId("u1")` 包装字符串，得到 `{ _tag: "UserId", value: "u1" }`    |
| `type Payload = { score: number, note?: string }`     | **Struct**（记录类型）。`?` 表示可选字段。字段名禁用 `_tag` 和 `_adt`                                |
| `type Mixed = Decision \| UserId \| "bypass" \| null` | **Union**（联合类型）。允许任一成员的值，如 `Decision.Approve`、`UserId("u1")`、`"bypass"` 或 `null` |
| `error Declined(reason: string)`                      | 名义错误，用 `Declined("limit")` 构造                                                                |
| `Option<string>`                                      | 用 `Option.Some("id")` 和 `Option.None` 表示有值和无值                                               |
| `Result<Option<string>, Declined>`                    | 区分成功查到、成功但未查到、业务拒绝三种结果                                                         |

命名类型可以前向引用。CLI 与语言服务器把同一目录中的 `.sc` 文件视为一个模块。顶层 `data`、`error`、`newtype`、`type`、`services` 中的服务和 `machine` 共用名称，重名时在两处声明上报错。类型可以单独放在同目录的 `types.sc` 中，机内声明只在该机内可见。不同机器可以声明同名私有类型。单台机器的私有类型不能重名，也不能与同一生成文件中的顶层类型重名，包括经其他类型间接引入的声明。子目录和相邻目录各自独立。浏览器和 MCP 接收独立源码时只使用该文本中的声明。

例如，`types.sc` 声明 `newtype OrderId = string`，同目录的 `orders.sc` 可直接写 `machine Orders { events { LOAD(id: OrderId) } }`。CLI 检查单个文件时会验证它引用的共享类型。检查目录时会报告所有文件的错误。`invoke` 可引用本机的 Actor 或[同目录子机](#同目录子机调用)。

自定义类型不接收类型参数。文件顶层与机内的 `type`、`newtype`、`data`、`error` 均不得覆盖下列内建类型。即使没有引用，校验器也会在声明名处报错。这条规则不限制字段、事件或动作名称。

- 无参数的类型包括 `string`、`number`、`boolean`、`undefined`、`void`、`unknown`、`never`、`any`、`object`、`bigint`、`symbol`、`Date`、`Error`、`RegExp`。另可直接写字面量类型 `null`。
- 接收一个参数的类型包括 `Option`、`Promise`、`PromiseLike`、`Array`、`ReadonlyArray`、`Set`、`ReadonlySet`、`Partial`、`Required`、`Readonly`、`NonNullable`、`Awaited`。数组也可写成 `Array<T>`，例如 `Array<string>` 与 `string[]` 等价。
- 接收两个参数的类型包括 `Result`、`Record`、`Map`、`ReadonlyMap`、`Pick`、`Omit`、`Exclude`、`Extract`。

旧脚本中未声明的类型名（如 `string2`）和外部限定名（如 `SDK.User`）现在会报错。请修正拼写或在模块中声明对应类型，如 `type User = { id: string }`。嵌套类型如 `Promise<Record<string, User[]>>` 会逐层检查名称与参数个数。类型兼容性和泛型约束仍由 TypeScript 检查。

别名直接自指或互指（如 `type A = B` 与 `type B = A | null`）会报 `type-alias-cycle`。请指定实际类型，或让递归经过记录字段、ADT、数组或容器的值，例如 `type Tree = { children: Tree[] }`。`type Future = Promise<Future>` 可以声明，但 `Awaited` 会解开 `Promise` 和 `PromiseLike`，因此 `type A = Awaited<Promise<A>>` 仍会成环。需要异步返回递归结构时，先定义 `Tree`，再写 `type Loaded = Awaited<Promise<Tree>>`。见 [ADR 0027](adr/0027-alias-cycles.md)。

### 查询结果与名义错误

- 无参变体写作 `Mood.Calm`、`Option.None`，不加括号。同一生成模块或同一规则包里，每次读取都是同一个冻结常量，`==` 按引用比较。对宿主传入、JSON 还原或其他模块创建的值，用 `ctx.mood is Mood.Calm` 检查变体。带参变体和 `Timeout()` 等错误构造器每次调用都创建新值。
- `Option<T>` 用 `Option.Some(x)` 表示查到值，`Option.None` 表示查无记录。`Option.Some(0)` 仍是命中。可省字段 `note?: string`、必填可空字段 `note: string | null` 和 `Option<string>` 含义不同，不能自动互转。
- `Result<T, E>` 用 `Result.Ok(value)` 或 `Result.Err(error)` 返回业务结果。可嵌套为 `Promise<Result<Option<number>, PaymentError>>`。内建构造器需写全名。旧模型需将自定义的 `data Result` 改为 `data PaymentResult` 等，同步更新对应的类型引用、构造器、匹配模式和宿主导入。
- `error PaymentDeclined(reason: string)` 声明名义错误。`PaymentDeclined("limit")` 产生 `{ _tag: "PaymentDeclined", reason: "limit" }`，没有 `_adt`。可用 `type PaymentError = PaymentDeclined | Timeout` 合并多个错误。机内声明仅供内部使用，公开的 Actor 失败类型和机器输出所涉及的错误都应放在文件顶层，包括经别名或容器引用的错误。

## 4. `machine` 内部声明块

所有声明区块（`input`、`output`、`context`、`events`、`internalEvents`、`emitted`、`actions`、`guards`、`actors`、`delays`、`predicate`、`facts`、`ruleset` 和机内类型声明）必须放在 `initial` 和所有状态（`state`、`choice`、`parallel`、`final`）之前。脚本中的 `ctx.*` 对应 CLI `eval -i` 输入的 `context` 对象，顶层键不能写成 `ctx`。

- `context { name: type = defaultValue }`：每个 Actor 独立初始化。v6 对直接声明的 `string`、`number`、`boolean` 分别补 `""`、`0`、`false`。允许 `undefined` 的类型（包括多层 `type` 别名）可省略并初始化为 `undefined`。其他类型须显式给出初值，可以用机器输入、字面量或构造器，例如 `tone: Tone = Tone.Harsh(1)`。缺少默认值可能通过语法校验，但会导致 v6 生成失败。
- `events { EVENT_NAME(param: type, ...) }`：外部输入事件及载荷字段。
- `internalEvents { EVENT_NAME(param: type) }`：由本机 `raise` 触发、用 `on` 处理的内部事件。
- `emitted { EventName(param: type) }`：由 `emit` 发给宿主订阅者的通知。
- `actions { actionName(param: type, ...) }`：转移或进入/退出时触发的动作（只能传声明过的参数个数）。
- `guards { guardName(param: type, ...) }` 声明同步宿主守卫，在转移上写 `[guard guardName(arg)]`。有[默认体](#宿主守卫的默认体)的守卫允许省略宿主实现。
- `actors { actorName(param: type): returnType }`：用于 `invoke` 异步调用的声明。
- `delays { retry deadline }`：为本机的 `after` 或 `timeout` 声明[命名延迟](#操作契约与命名延迟)。

### 机器输入、上下文赋值与终态输出

下面的[支付示例](../examples/models/features/payment-receipt.sc)从创建参数取得订单号。扣款成功时，机器保存并返回凭据，审计动作直接接收本次扣款结果。扣款失败时，机器清空凭据并返回 `null`。

```sc
machine PaymentReceipt {
  input { orderId: string }
  context {
    id: string = input.orderId
    receipt: string | null = null
  }
  output: string | null

  actions { audit(receipt: string) }
  actors { charge(orderId: string): Promise<string> }

  initial charging
  state charging {
    invoke charge(ctx.id) {
      onDone -> paid assign { receipt = event.output } / audit(event.output)
      onError -> failed assign { receipt = null }
    }
  }
  final paid output ctx.receipt
  final failed output ctx.receipt
}
```

- **创建**。每台机器至多声明一个 `input` 块，字段间用空白分隔。宿主用 `createActor(logic, { input: { orderId: "A1" } })` 提供必填字段。只有 `context` 初始化表达式可读机器输入。要在后续转移读取订单号，先写 `id: string = input.orderId`，再读 `ctx.id`。
- **转移**。在目标之后、可选的 `/ 动作` 之前写一个 `assign { 字段 = 值, 字段 = 值 }`。直连事件、`after`、容器 `onDone`、事件 `match` 的各分支和 `invoke` 的 `onDone`、`onError` 都支持这一写法。`match` 分支可使用模式绑定。只有选择规则集时才有该次求值的 `facts`。左侧只写已声明的顶层上下文字段名。
- **完成**。机器声明 `output: 类型` 后，至少要有一个顶层 `final`，每个顶层 `final` 都要给出类型兼容的 `output` 值。可返回更新后的上下文字段、字面量、构造值或数值表达式。嵌套终态和未声明输出的机器不能写终态输出。宿主在快照的 `status` 为 `"done"` 时读取 `output`。

**同一次转移读到哪个值？** 所有赋值右侧、转移动作的实参和宿主动作的 `scope.context` 都读取转移前的快照。XState v6 将赋值作为一个浅补丁应用，保留未写字段。例如 `assign { a = ctx.b, b = ctx.a }` 会交换两项。目标态的 `entry` 和终态输出读取更新后的快照。

同一补丁重复写键会报错（Error）。如果将示例中的动作改为 `audit(ctx.receipt)`，校验器会在读取处发出旧值警告（Warning）。此时传入的是旧凭据，示例中为 `null`，也不符合 `audit` 的 `string` 参数类型。需要新凭据时直接传 `event.output`。若目标为普通状态，也可将动作移到它的 `entry`，并确保动作接受该字段的类型。`final` 没有 `entry`，普通自转移也不会重跑 `entry`。

`input`、`output`、`assign` 和 `choice` 仍可作为普通标识符。`ctx.input` 读取名为 `input` 的上下文字段，`invoke` 的 `onDone` 中的 `event.output` 是本次调用的完成值。

### 状态输入与 Typestate 约束

[支付状态](../examples/models/features/payment-status.sc)把失败原因留在失败态，把凭据写入共享上下文。

```sc
machine PaymentStatus {
  context { receipt: string | null = null }
  events {
    FAIL(reason: string)
    RETRY(currency: string)
    SETTLE(receipt: string)
    CLOSE
  }
  actions {
    requestPayment(currency: string)
    showFailure(failure: string)
    showReceipt(receipt: string)
  }

  initial Pending("USD")
  state Pending(currency: string) {
    entry requestPayment(input.currency)
    on FAIL -> Failed(event.reason)
    on SETTLE -> Settled assign { receipt = event.receipt }
  }
  state Failed(reason: string) {
    entry showFailure(input.reason)
    on RETRY -> Pending(event.currency)
  }
  state Settled where { receipt: string } {
    entry showReceipt(ctx.receipt)
    on CLOSE -> Closed
  }
  final Closed
}
```

- **传参**。普通 `state` 可声明参数，多个参数用逗号分隔。从外部进入时按声明顺序传入数量、类型匹配的实参。事件、定时、容器完成、`match` 和 `invoke` 分支都在目标名后、`assign` 前传参，实参读来源状态的旧快照。示例中的 `on FAIL -> Failed` 缺参，`on FAIL -> Failed(42)` 类型不符。不能从外部直达子态而跳过参数化祖先的传参。
- **初态**。`initial Pending("USD")` 使用静态实参，不能读取 `ctx`、`event` 或 `input`。复合态即使只有一个子态，若该子态需要参数，也须写出 `initial` 并传参。
- **作用域**。`input.reason` 只在直接声明它的 `Failed` 状态内有效，退出后失效。子态不能借此读取父态参数。机器输入只在上下文初始化时可读，`ctx.input` 始终指向上下文字段。若模式将变量绑定为 `input`，该分支优先读绑定值。
- **保留输入**。普通自转移或子态指向已激活的参数化祖先时只写目标名，如 `-> Failed`。原输入保留，转移动作仍可执行，目标不重跑 `exit`、`entry` 或 `invoke`。活动子态也会保留。若要更换输入并重启生命周期，写 `on FAIL -> Failed(event.reason) reenter`。省略 `reenter` 却重新传参，或写了 `reenter` 却漏传参数，都会报错。
- **进入约束**。`where { receipt: string }` 将已声明的 `ctx.receipt` 从 `string | null` 窄化为 `string`。可在状态参数列表后写 `where`，多个字段用空白分隔。初始进入或转移更新后的上下文必须满足所有激活状态的约束。删掉示例中的 `assign` 或改写为 `receipt = null` 都会报错。`where` 不赋值，也不代替守卫。

状态参数和状态约束仅支持 v6。Mermaid 在状态上标出 `input` 参数名与 `where` 字段名，在边上区分传参和 `assign` 写入。宿主访问方式见[独立包示例](EMIT-PKG.md#按状态读取快照)。

## 5. `facts`：单轮无环派生特征

`facts` 提炼本轮可复用的值，如分差和布尔条件。规则内通过 `facts.<name>` 引用。

```sc
facts(event: MSG) {
  isStrong   = event.intensity >= 70
  gap        = 30 - ctx.trust
  isLowTrust = facts.gap > 0
  escalated  = event.kind == "insult" and (facts.isStrong or facts.isLowTrust)
}
```

规则与约束：

- **允许互相引用，但不能成环**：编译器会按依赖先后顺序自动排序计算；若 `a` 依赖 `b`、`b` 依赖 `a` 会直接报错。
- **同机器内名称唯一**：重复声明同名 `fact` 会报错。
- **只能引用已声明的 `facts.<name>`**：拼错名字会报错。
- **转取后仍检查字段名**。若 `Row` 只声明了 `price`，写 `copy = ctx.row` 后应读 `facts.copy.price`。写成 `facts.copy.prcie` 会在 `prcie` 上报错（`unknown-fact-field`）。嵌套记录和单变体 `data` 同样检查，详见 [ADR 0020](adr/0020-fact-field-diagnostics.md)。
- **分派后预计算**。只计算本次参与的事实块，块内即使未被规则臂读取的项也会求值。`facts(event: MSG)` 中可直接计算 `event.intensity / 100`。若同时允许 `RESET`，应先用 `event.type == "MSG" and …` 保护这次除法。
- **单轮计算**。跨轮保留的值写入 `context`。

### 事件输入域

凡直接读取 `event` 或经 `facts` 间接使用事件的声明，都要在首槽声明 `event: A | B` 或 [`event: Option<A | B>`](#显式可选事件域)。固定写 `event:`，不写 `e:` 或 `event.A`。冒号后只解析本机 `events` 与 `internalEvents` 中互不重复的名字，同名类型不干扰解析。`emitted` 只供输出。无事件槽的规则与事实可读上下文和公共事实，不可捕获事件。事件槽不接受 `A | null`、`A?`、嵌套 `Option` 或任意业务类型。只想复用判断时，优先拆出无事件表或纯谓词。

[审核队列](../examples/models/features/rule-event-domains.sc)有三张表。`available` 只读公共事实。`manual(event: SUBMIT | RETRY)` 还可读同域的 `over`。`original(event: SUBMIT)` 也能看到 `over`，反过来，双事件规则不能读只对 `SUBMIT` 声明的事实。短路条件不能放宽声明域。

| 调用位置 | 写法与约束                                                                                                      |
| -------- | --------------------------------------------------------------------------------------------------------------- |
| 转移守卫 | `on SUBMIT \| RETRY [ruleset manual(event)] -> Review` 要求表接收这两个事件。                                   |
| 事件分流 | `on SUBMIT -> match original(event) { _ => Review }` 传当前事件，无输入槽的表写 `match available`。             |
| 进入分流 | `choice Route { match manual(event) { true => Review \| false => Approved } }` 要求每个可达入口都携带域内事件。 |

传当前事件时，检查 **可达触发 ⊆ 表域 ⊆ 事实域**。`on A | B` 的共享分支只能看到同时覆盖 A 和 B 的事实，传整个 `facts` 也遵守此限制。选择器以外的分支（`if`、目标实参、赋值和动作）按该位置实际可达的触发集合检查。可通过连续 `choice`、历史恢复或并行进入的路径也计入。漏写槽位报 `missing-event-domain`，引用不兼容的事实报 `fact-event-domain`，漏传或传错实参报 `rule-event-argument`，触发不匹配报 `rule-event-domain`。

用同一份输入对比批量分派与单表校验。下面第一条执行 `available` 和 `manual`，`skipped.original.reason` 为 `domain-mismatch`。第二条指定了不接收 `RETRY` 的表，返回 `ok: false` 并以非零状态退出。

```sh
statechart-cli eval examples/models/features/rule-event-domains.sc -i '{"context":{"limit":500},"event":{"type":"RETRY","amount":600}}' --json
statechart-cli eval examples/models/features/rule-event-domains.sc -r original -i '{"context":{"limit":500},"event":{"type":"RETRY","amount":600}}' --json
```

省略 `event` 时只运行无事件表，其他表标记 `missing-event`。传空对象、未知标签或内部事件会报错。命中事件表时先检查必填自有字段和载荷类型，再计算可见事实。共享事实只算一次，`results` 中各表的 `facts`、命中臂与独立调用一致。全跳过时不会求值。详见[机外求值接口](EMIT-PKG.md#机外规则求值)与 [ADR 0022](adr/0022-rule-event-domains.md)。

### 显式可选事件域

[BidWindow](../examples/models/features/optional-events.sc) 在买家出价时用新报价，过期时取已有报价。两条路径共用一张表，调用方明确选择有值或缺席。

```text
ruleset settle(event: Option<BID | REVISE>, reserve: number) {
  Some(event) if facts.valid and event.amount >= reserve => event.amount
  | Some(_) => 0
  | None => ctx.standing
}
```

- **传值**。`settle(Option.Some(event), 50)` 要求所有可达触发都有域内业务事件。`settle(Option.None, 50)` 在任何入口都可以用，包括超时和初始进入。不要求有生命周期调用点。不能省略、直接传 `event` 或让运行时自动包装。
- **绑定**。只有这种表的臂首可写 `Some(模式)` 和 `None`。`Some(event)` 让本臂的 `if` 与右值读取内部事件，`Some({ amount })` 只绑定字段，`Some(_)` 只匹配有值事件。联合域有的事件没有此字段时，用 `Some({ amount }) if amount is number` 验证后再按数值使用。未遮蔽的 `event` 仍是整个 Option。内部沿用普通模式，如 `Some({ reading: Option.Some(n) })`。普通表中的 `Some(x)` 仍按调用解析。
- **字段与标签**。`Some(event) if event.type == "BID"` 只筛选事件名，不能据此在右值读取联合中的专有字段 `event.amount`。用 `Some({ amount }) if amount is number => amount` 捕获并验证字段。开放记录按自有键匹配，宿主传来的 `KEEP` 也可能带 `amount`。若只接受 `BID` 的金额，同时检查两者，写 `Some({ amount }) if amount is number and (event is Option.Some(e) if e.type == "BID") => amount`。这里的 `event` 仍是外层 Option。
- **穷尽**。每张可选表必须恰好写一个无条件 `None` 臂。拒绝 `None if …`、顶层 `_`、裸绑定及任意条件臂。`first` 还必须用无条件 `Some(_)` 或 `Some(名字)` 覆盖有值输入，通常放在更具体的有值模式之后。
- **多命中**。`Some(_)` 会和其他匹配的有值臂一起贡献。没有命中的有值输入得到 `[]`（`collect`）或 `0`（`sum`、`max`、`count`）。`max` 缺少全覆盖的有值臂时会警告。显式缺席只命中 `None`，所以 `count` 计 1。想让缺席贡献零，用 `sum` 写 `None => 0`。
- **事实**。`facts(event: Option<BID | REVISE>) { valid = event is Option.Some({ amount }) if amount >= 0 }` 用完整限定名。除公共事实外，只能引用同种形式且覆盖消费域的事实。外层路由分支仍按真实触发读取普通事实，不继承表内绑定。

命令依次得到 `75` 和 `80`。省略 `event` 时，单表报错，批量跳过 `settle`。详见 [ADR 0026](adr/0026-optional-event-domains.md)。

```sh
statechart-cli eval examples/models/features/optional-events.sc -r settle -i '{"context":{"standing":80},"event":{"_adt":"Option","_tag":"Some","value":{"type":"BID","amount":75}},"arg":50}' --json
statechart-cli eval examples/models/features/optional-events.sc -r settle -i '{"context":{"standing":80},"event":{"_adt":"Option","_tag":"None"},"arg":50}' --json
```

## 6. `ruleset` 规则表与五种命中策略

```text
ruleset <规则名> [输入槽] [strategy first | collect | sum | max | count] [-> <整表类型> [fails <错误类型>]] {
  | <条件表达式> => <返回值>
  ...
  | _ => <兜底返回值>
}
```

`strategy` 后用空格接策略名，例如 `strategy sum`。省略时默认 `first`。本节的条件臂和 `_` 兜底适用于普通表，可选事件表改用前述模式臂。带右值的策略有四种，[`count`](#计数策略-count) 只写条件。

| 策略            | 行为                             | 典型用途                         | 注意点                                                                                                  |
| --------------- | -------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `first`（默认） | 按顺序返回**第一条**命中分支     | 最终状态分类（如 `Mood`）        | 建议以 `\| _ => ...` 结尾，否则全不命中时运行期会抛错（Validator 会警告）；`_` 后的分支不可达并触发警告 |
| `collect`       | 收集**所有**命中分支的结果为数组 | 打标签（如 `tags -> string[]`）  | 无命中默认值为 `[]`，写 `_ => "neutral"` 则为 `["neutral"]`                                             |
| `sum`           | 对所有命中分支求和               | 累加增量（如 `scoreDelta`）      | 返回类型必须是 `number`，无命中时默认返回 `0`                                                           |
| `count`         | 统计命中的条件臂数               | 统计已找到的线索                 | 可省 `-> number`，不写 `=>` 或顶层 `_`，无命中返回 `0`                                                  |
| `max`           | 取所有命中分支最大值             | 取情绪峰值（如 `peakIntensity`） | 返回类型必须是 `number`。缺少 `_` 时在声明处警告（Warning），无命中时默认返回 `0`                       |

箭头描述整张表的结果。按 [ADR 0025](adr/0025-ruleset-inputs-and-results.md)，`sum`、`max`、`count` 固定返回 `number`，可省略 `-> number`。`first`、`collect` 的结果仅在所有臂都能确定为同一类型时可省略。字面量拓宽到 `number`、`string`、`boolean`，同一 ADT 的变体推到所属类型，同构数组按层处理。若出现 `ruleset-result-inference`，请为异构、可能缺值、`null`、结构记录或泛型结果显式标注。调用方不会改变推断。

`strategy collect -> string[]` 的每一臂返回一个字符串，整表保留命中顺序与重复值。收集数组用 `-> string[][]`。数组别名和 `Array<T>` 同样只取一层元素。旧的 `collect -> string` 会报 `collect-result-array`，请补 `[]`，联合元素写成 `-> (string | number)[]`。

`first`（含默认策略）写 `-> T` 时直接返回 `T`。仅该策略支持 `-> T fails E`，等价于 `-> Result<T, E>`。每一臂都要返回完整的 Result，编译器不会自动补 `Ok`。`fails` 前必须写成功类型。`collect` 可显式写 `-> Result<T, E>[]`，按顺序收集各次命中的结果并保留重复值。规则返回 `Err` 仍算命中，不触发 `onError`。零命中的 `first` 和耗尽求值预算仍会报错。

`sum` 可省略冗余的 `_ => 0`。`sum`、`max` 和 `collect` 只在没有条件命中时使用显式兜底。例如 `max` 命中 -20、-10 时，即使写了 `_ => 10` 仍返回 -10。若所有分支都未命中，隐式的 `0` 可能大于任何有效样本。遇到 `max-without-fallback`，先确认业务上如何表示缺少样本。需要保留空的 `matchedArms` 时可接受警告。显式写 `_ => 0` 会多一条 wildcard 轨迹。两种兜底均不导出贡献。

规则集名称不能重复或占用 `rule_contribution`、`fact_` 前缀。

在普通事件域内可引用 `event`、`event.type` 与载荷字段。可选域先匹配 `Some` 再访问内部事件。`invoke` 的 `onDone` 可直接读 `event.output`，`onError` 可读 `event.error`。这两种触发都没有可传入规则的业务事件。

**转取不会补值。** 若 `GO(row: Row)` 的 `Row` 声明了 `memo?: string`，`facts(event: GO) { label = event.row.memo }` 的 `facts.label` 仍可能是 `undefined`。别名、可选的中间对象和多次转取都保留这一点。把它传给必填的 `show(text: string)`、状态参数、守卫或构造器会报 Error。可以让接收方显式处理 `string | undefined`。若接口必须接收字符串，用 `facts.label is string => Option.Some(facts.label)`、`_ => Option.None` 分流，只在 `Option.Some(text)` 臂调用 `show(text)`。空字符串也会通过类型检查。

**不同事件携带不同字段时**，可以先判断事件类型，或显式声明结果允许 `undefined`。例如，事件声明为 `A(n: number)`、`B` 时，以下两种写法分别为 B 返回 0 和 `undefined`。

```sc
ruleset count(event: A | B) -> number {
  | event.type == "A" => event.n
  _ => 0
}
ruleset maybeCount(event: A | B) -> number | undefined { _ => event.n }
```

`facts(event: A | B) { raw = event.n }` 可供两种事件共用。`on A -> match …` 确定有 `n`，可以给必填参数传 `facts.raw`。`on B` 则只能交给允许缺值的槽位。如果 `A` 自己声明的是 `n: number | undefined`，单凭事件名也不能证明有值。

**注意构造时机。** 设 `newtype Count = number`。`facts(event: A | B) { boxed = Count(event.n) }` 对 B 不安全，即使结果臂先检查 `event.type` 也会报错。若只需给 A 使用，将事实块限定为 `(event: A)`。若同一张表必须接收两种事件，把构造放进受保护的臂，如 `event.type == "A" => Count(event.n)`。

若改写成 `ruleset count(event: A | B) -> number { _ => event.n }`，校验器会在必填读取处警告 `missing-event-field`。当某个已声明事件一定会命中该分支、又缺少对应的首层字段时，诊断会列出一个这样的事件。无法确定分支是否可达或只涉及更深层结构差异时仍需运行时检查。收到 B 时会抛出 `TypeError: Missing required value: count#0 event.n`。`#0` 指第一条分支。直接读取、经 facts 转取和嵌套路径都适用。条件中直接读取缺失字段仍得到 `undefined`。

检查依据是命中分支的结果类型、`collect` 的元素类型，或 ADT、Newtype、名义错误、`Option`、`Result` 构造参数各自的类型。类型别名会展开。含 `undefined` 的 Union、`unknown`、`any` 和 `void` 都允许缺值。外层结果可选不会放宽构造参数的要求。升级现有脚本时，请检查直接返回某个事件特有字段的分支。

例如收到 B 时，`Option.Some(event.n)` 在 `Option<number>` 下抛出 `TypeError`，在 `Option<number | undefined>` 下保留自有字段 `value: undefined`，两者都不会变成 `Option.None`。

条件表达式支持：

- 逻辑：`or`、`and`、`!` / `not`、圆括号 `(...)`（优先级：`!` > `and` > `or`）
- `==`、`!=` 使用严格相等和不等，对象按引用比较。顺序比较 `>=`、`<=`、`>`、`<` 要求两边能同为数字或同为字符串。
  - `facts`、规则条件和 `if` 在两边类型确定不相容时，对右操作数报 `incompatible-comparison`。例如 `ctx.xx` 是数字，`ctx.xx == ctx` 比较了数字和整条记录，应选择具体字段，如 `ctx.xx == ctx.limit`。
  - 字面量按基本类型检查，`0.25 | 0.5` 可以与 `0` 比较。联合类型有可比较的分支就允许，`any`、`unknown` 不据此报错。需要保证实际取值时，先在 `if` 用 `is` 收窄。详见 [ADR 0019](adr/0019-comparison-and-constants.md)。
- 模式匹配：`is <Pattern> [if <RuleExpr>]`
  - [票据审核](../examples/models/features/pattern-if.sc)用 `if` 检查读到的票号，再用 `state Issued where { accepted: string }` 约束入态值。`if` 只能跟在模式后，不能用作一般条件表达式。迁移旧模型时，按 `legacy-pattern-where` 的位置将模式后的 `where` 改为 `if`，保留状态类型精化、字符串和注释。详见 [ADR 0024](adr/0024-pattern-if.md)。
  - 模式变量只对当前 `if` 条件和顶层 `is` 规则臂的返回值可见。仅加括号仍保留绑定，例如 `(ctx.tone is Tone.Harsh(sev)) => sev`。把新绑定带到这个 `is` 外的 `and` 或 `or` 另一侧会报 `pattern-binding-out-of-scope`。把同一个模式的附加条件移进 `if`，可在其中[收窄已有绑定](#用-if-收窄本臂绑定)。独立的备选路径拆成多条规则臂。
    ```sc
    // ✅ 正确：is 作为顶层条件，额外条件放 if 里
    | (ctx.tone is Tone.Harsh(sev) if sev >= 85 and facts.isLowTrust) => sev

    // 避免：顶层混写 and/or，会导致 sev 变量无法绑定到右侧返回值
    // | ctx.tone is Tone.Harsh(sev) and facts.isLowTrust => sev
    ```

值与路径引用：

- 允许的根对象：`ctx.<field>`、`event.<field>`、`facts.<name>`、字面量（`"ok"`、`10`、`true`、`null`）。
- 构造函数：`Mood.Upset("reason", 80)` 或无参 `Mood.Calm`。
- `facts` 和 `ruleset` 中的路径禁止访问 `__proto__`、`constructor`、`prototype`，否则报 `protected-rule-path`。具名模式和记录模式可以匹配合法声明的同名自有字段，例如 `event.rec is { prototype } => prototype + 1`，不读取继承属性。

### 单一业务输入

同一个判断要试算不同政策时，把政策交给规则表。[ReviewDesk](../examples/models/features/rule-inputs.sc) 用同一个记录控制是否受理、分流和收集原因。规则表不可重载，不可从其他规则表、`facts`、`predicate` 或赋值中调用。

| 声明                                                         | 机内调用                                              |
| ------------------------------------------------------------ | ----------------------------------------------------- |
| `ruleset available`                                          | `[ruleset available]`，无输入槽时不加括号             |
| `ruleset open(policy: ReviewPolicy)`                         | `[ruleset open(ctx.policy)]`                          |
| `ruleset manual(event: SUBMIT)`                              | `on SUBMIT -> match manual(event)`                    |
| `ruleset route(event: APPLY \| RETRY, policy: ReviewPolicy)` | `match route(event, ctx.policy)`，同样适用于 `choice` |

必选事件槽传 `event`，可选槽传 `Option.Some(event)` 或 `Option.None`。另外最多声明一个有类型的业务参数，多字段用具名类型或记录。形参不能叫 `ctx`、`context`、`input`、`event` 或 `facts`。仅本表的条件、模式守卫和结果可读形参，局部模式绑定可遮蔽它。事实块不接收业务参数。带机外入口的规则不能通过参数、推断结果、`fails` 或别名泄漏机内 `error`。把错误提升到模块顶层，或者限定为只接收内部事件的表。

业务实参在到达调用时按值求一次，先于本次事实计算。可用当前作用域的 `ctx`、事件字段、状态输入和纯值表达式。不能传整条事件充当业务参数，也不能读 `facts`。例如 `onDone [ruleset eligible(event.output + input.n)]` 可向无事件域的表传数值，不能用 `event.type` 读取生命周期标签。缺参先查 `rule-argument-count`，类型不符查 `rule-argument-type`，作用域不符查 `rule-argument-scope`。

CLI 用 `-r`、MCP 用 `ruleset` 指定单表，业务值放在 `arg`。批量求值时省略表名，改用 `args` 按**表名**传值。空白表名、混用两键或用错模式都会在求值前报错。

下例金额 6 超过限额 5，命中 `route#1`，得到 `Lane.Manual`。第二条省略事件，只有 `open` 运行，`route` 与 `reasons` 都跳过。

```sh
statechart-cli eval examples/models/features/rule-inputs.sc -r route -i '{"context":{"policy":{"enabled":true,"limit":5}},"event":{"type":"APPLY","total":6},"arg":{"enabled":true,"limit":5}}' --json
statechart-cli eval examples/models/features/rule-inputs.sc -i '{"context":{"policy":{"enabled":true,"limit":5}},"args":{"open":{"enabled":true,"limit":5}}}' --json
```

### 带值规则的分臂迁移

`first`（含默认策略）、`collect`、`sum`、`max` 从第二臂起必须在每个条件前写 `|`。首臂和兜底 `_` 前可省略。遇到 `missing-rule-arm-separator`，按旧模型的条件起点补写 `|`，再核对分支结果。换行和注释无法代替分隔符。

例如旧规则 `ctx.n > 0 => ctx.n -1 == ctx.n => 2 _ => 0` 应写成 `ctx.n > 0 => ctx.n | -1 == ctx.n => 2 _ => 0`。当 `ctx.n` 为 1、-1、0 时分别返回 1、2、0。竖线明确了负数属于下一条件。见 [ADR 0014](adr/0014-numeric-expressions.md)。

### 计数策略 count

`strategy count -> number` 逐条检查条件，每命中一臂加一。下面两条规则对同一批输入给出相同的值和命中位置。`score` 达到 70 且 `repeat` 为真时得 2，只满足一项得 1，均不满足得 0。

```sc
machine Signals {
  events { REPORT(score: number, repeat: boolean) }
  facts(event: REPORT) { high = event.score >= 70 }
  ruleset count(event: REPORT) strategy count -> number {
    | facts.high
    | event.repeat
  }
  ruleset equivalent(event: REPORT) strategy sum -> number {
    | facts.high => 1
    | event.repeat => 1
  }
}
```

至少写一条条件。第一臂可省略 `|`，从第二臂起必须用 `|` 分隔，换行和注释不能代替它。`ctx.a | (ctx.b)` 是两个条件，`ctx.a (ctx.b)` 会按一次构造器调用解析。可以使用 `is` 和 `if`，例如[雾港](../examples/models/fog-harbor/fog-harbor.sc)用 `ctx.chart is Option.Some(_)` 判断是否找到海图。`_` 可在模式里忽略载荷。计数臂不接受顶层兜底、`=>` 右值或 `fails`。需要权重或自定义空值时用 `sum`。

重复的条件分别计数。上例两项都命中时，`matchedArms` 依次记录 `count#0` 和 `count#1`，每条的 `result` 和导出的 `rule_contribution` 值都是 `1`。无命中时保留主结果 `0`，`matchedArms` 为空，不产生贡献。见 [ADR 0013](adr/0013-count-strategy.md)。

## 7. 状态、转移、`entry`/`exit` 与 `match` 绑定规则

- 有状态的 `machine`、有子状态的 `region` 和含多个子状态的复合 `state` 必须声明 `initial <stateName>`。纯规则机器不需要 initial。统计子状态数量时忽略 `history`。只有一个无参普通子状态的复合 state 可以省略 initial，建议显式指定。initial 写在子状态和钩子之前，末尾不加分号。
- 需要结束机器或所在区域时写 `final <name>`。终态不接收状态参数，也不能挂 `entry`/`exit`。无出边的普通状态仍保持活动，若需要保留状态输入，可以保留该状态和 `dead-end-state` 警告。
- 普通 `state` 内部可用生命周期钩子：`entry action1, action2("note")` 和 `exit cleanup`。
- 当多个事件的处理完全相同时，可写 `on A | B -> Next`。可列举不同的公开或内部事件，共享直连转移、无目标动作或 `-> match`，同组不得重名。每个事件在原位置独立参与匹配，保留自己的 `event.type`、载荷与父态兜底。定时器、调用和完成分支不能混入列表。
- 例如[发言轮转](../examples/models/werewolf-configurable/table.sc)的 `on SPEAK | PASS | TIMEOUT [stale(event.day, ctx.day) or not guard alive(event.by)] / emit CommandRejected`。三种事件都必须提供合适的 `day` 和 `by`。只有 `SPEAK` 带 `text`，要读它就单写成功分支，或在规则内先检查 `event.type`。共同字段也要逐一满足目标类型，含经 `facts` 读取的可选字段。
- 普通状态常用以下四种写法
  1. **直连转移**：`on EVENT [guard guardName(arg)] -> target / action1, action2(arg)`（详见[转移守卫](#转移守卫)）
  2. **定时转移**：`after 24h -> target / action`（单位：`ms`、`s`、`m`、`h`）
  3. **异步调用**：`invoke actor(ctx.id) { onDone -> ok  onError [guard canRetry] -> retry / inc }`
  4. **规则集分流（`match`）**：
     ```sc
     on MSG -> match pickMood(event) {
       | Mood.Calm             => idle
       | Mood.Happy(reason)    => warm / logMood(reason)
       | Mood.Upset(reason, _) => defensive / logMood(reason)
     }
     ```
     - **跳回自身**：直接写当前状态名（如 `=> idle`）。普通自转移执行转移动作，不重入当前状态，也不重新启动该状态的调用。每次进入 `match` 决策，规则集只求值一次。
     - **穷尽性**：对 `strategy first` 的规则集，`match` 必须覆盖返回类型（如 `Mood`）的全部变体，或者用 `| _ => ...` 兜底；重复分支会报错。
     - **动作实参**。可以传字面量、数值表达式或构造值，例如 `/ logMood(reason)` 使用当前分支的绑定，`/ record(event.intensity / 2)` 传入计算结果。路径可读 `ctx`、`event`、当前状态的 `input.*`，选择规则集时还可读 `facts`。未绑定标识符会报错。

嵌套复合状态 / 并行区域（可选进阶）：

```sc
parallel Session {
  region audio {
    initial muted
    state muted { on UNMUTE -> live }
    state live  { on MUTE -> muted }
  }
  region chat {
    initial open
    state open { on CLOSE -> closed }
    final closed
  }
}
```

### 纯谓词

在机内声明 `predicate stale(sent: number, today: number) { sent != today }`。至少给一个形参并逐一标注类型，可写内联联合。返回类型固定为 `boolean`，主体和逻辑操作数都须为布尔值。只读形参和局部模式绑定，允许构造值和无环调用本机其他谓词。把上下文、事件、状态输入或事实作为实参传入，禁止在函数体内隐式捕获它们、调用宿主或求值规则表。名字不得与可见构造器冲突。`predicate` 和 `guard` 均可用作标识符。

- 调用可出现在守卫、事实、规则条件和结果、分支 `if`、赋值、状态或其他调用的实参和终态输出。静态初值、模式和类型位置不接受调用。谓词不导出收窄证明或绑定。如 [PatrolBot](../examples/models/patrol-bot/patrol-bot.sc) 先用 `value is number` 收窄，再调用 `inRange(value)`。
- `[stale(event.day, ctx.day) or not guard alive(event.by)]` 先按值从左到右各读取一次两个实参，再执行 `stale`。若日期过期，连 `event.by` 也不会读。函数体内的短路无法延迟已经传入的实参，需要延迟时拆为两个叶子。
- `facts` 是每轮规则求值的派生值，纯谓词可复用且不允许宿主覆盖。需要宿主决策用 `guards`。需要 `matchedArms` 和 `ruleId` 时保留 `ruleset`。谓词调用沿用所在规则的证据，不另建轨迹。

### 转移守卫

[包裹入柜](../examples/models/features/parcel-locker.sc)把三种判断写在同一条转移上。`toBe(event.sealed, true)` 先检查封箱标记，纯谓词 `fits` 分别检查宽和高。只有包裹已封箱，宽和高都在 `(0, 60]` 厘米内，才调用宿主守卫 `guard available(event.locker)` 查询柜子是否空闲。任一判断失败就走下一条 `on DEPOSIT` 转移。

[费用审核](../examples/models/features/expense-review.sc)按源码顺序尝试三条 `SUBMIT` 转移。已锁定，或既无凭证又不符合豁免条件时，进入 `Blocked`。其余申请中，超过 500 的交给人工审核，刚好 500 的直接通过。

```sc
machine ExpenseReview {
  context { limit: number = 500 }
  events { SUBMIT(amount: number) RETRY }
  guards { isLocked hasReceipt exempt(amount: number) canRetry }

  facts(event: SUBMIT) { overLimit = event.amount > ctx.limit }
  ruleset needsReview(event: SUBMIT) -> boolean {
    | facts.overLimit => true
    | _ => false
  }

  initial Editing
  state Editing {
    on SUBMIT [guard isLocked or not (guard hasReceipt or guard exempt(event.amount))] -> Blocked
    on SUBMIT [ruleset needsReview(event)] -> Manual
    on SUBMIT -> Approved
  }
  state Blocked {
    on RETRY [guard canRetry and !guard isLocked] -> Editing
  }
  final Manual
  final Approved
}
```

直接事件转移、`after`、`timeout`、容器 `onDone` 和 `invoke` 的 `onDone`、`onError` 都可在效果前写一对方括号。守卫为假就继续尝试下一条，最后可写无守卫的转移兜底。事件 `on EVENT -> match` 要筛选分支时用臂上的 `if`。

- **仅组合具名判断**。方括号内可用 `stale(event.day, ctx.day)`、`guard name` 和 `ruleset name`，禁止裸路径、内联比较和字面量。`[event.generation == ctx.generation]` 会收到 `transition-guard-comparison` 提示。可定义 `predicate same(a: number, b: number) { a == b }`，再写 `[same(event.generation, ctx.generation)]`，也可改用返回布尔值的 `ruleset`。旧 `[online]` 改为 `[guard online]`。带参宿主也要加前缀，即使同名谓词可用，裸调用也会报错。若宿主名为 `guard`，写 `[guard guard(true)]`。
- **字段判等**。[配置版狼人杀](../examples/models/werewolf-configurable/table.sc) 用 `[toBe(event.tally.duplicate, true) or invalidTarget(event.by, event.target, event.tally)]` 拒绝重复票，命中即跳过后续检查。也可单独写 `[toBe(event.ready, true)]`。内建 `toBe` 只能作为直接守卫叶子，不能嵌入实参、谓词、事实、规则或赋值。第一个参数必须是可读字段路径，第二个必须是可赋给该字段的字符串、有限数（含负数）、布尔或 `null` 字面量。两参均不能有分组、计算或调用。拒绝 `undefined` 字面量及类型含 `any` 或 `unknown` 的字段。
  - 字段类型为 `"Night" | "Day"` 时，`toBe(ctx.phase, "Dusk")` 报错。普通 `==` 仍按运行时种类检查。到达时只读一次，严格判等，缺键和显式 `undefined` 均不匹配 `null`。判断不向动作或后续叶子传递收窄证明。
  - 谓词及构造器不能占用内建名。同名宿主写 `[guard toBe(...)]`，无参写 `[guard toBe]`。改名后才能在本机使用内建。
- **组合宿主守卫**。`[guard canRetry and not guard isLocked]` 等价于 `[guard canRetry and !guard isLocked]`。可用括号分组。优先级从高到低为 `not` 或 `!`、`and`、`or`。从左到右短路，实际到达的每次调用只执行一次。上例中 `isLocked` 返回真便跳过其余调用，`hasReceipt` 返回真也会跳过 `exempt` 及其实参。重复写同一调用会按到达次数分别执行。无参宿主写 `guard 名称`，省略空括号。
- **规则守卫与混合短路**。`ruleset needsReview(event)` 可单独使用，也可写 `[ruleset needsReview(event) and (guard senior or !guard isLocked)]` 或 `[not ruleset needsReview(event)]`。与宿主调用遵循相同的优先级和短路规则，每个到达的引用求值一次，未到达时连规则事实也跳过，显式重复不缓存。只允许本机默认或显式 `first`、返回 `boolean` 且无 `fails` 的规则集。普通表必须显式写 `_`，否则引用处报 Error。可选事件表按[模式臂](#显式可选事件域)检查穷尽。有事件槽时必须先传事件实参。另可传一个[业务值](#单一业务输入)。与宿主同名时按前缀区分。其他操作数和右侧不能读取规则内部的 `facts` 和模式绑定。
- **输入边界**。规则读取转移前的上下文。必选事件表必须显式接收当前事件。定时器、容器完成和调用分支可使用无事件表、向可选表传 `Option.None`，或将可用值传给纯谓词。规则中的 `missing-event-field` 是警告。若本次触发必然读到缺失的必填值，守卫引用处会报错 `missing-guard-event-field`。要检查调用结果，可写 `onDone [toBe(event.output.ready, true)]`、宿主守卫 `onDone [guard valid(event.output)]` 或下节的直接匹配。

使用组合或规则守卫时，各条转移的实参按实际触发器校验，相邻分支也不能借用其他事件的字段。若动态输入让组合中的某个调用或规则守卫实际返回字符串 `"false"` 等非布尔值，生成代码会抛出 `TypeError`。单个 `[guard ready]` 保持宿主布尔签名。详见 [ADR 0021](adr/0021-pure-predicates.md)。

### 宿主守卫的默认体

把**可被宿主替换的策略**写在守卫签名后的花括号里。`guards { online fast(amount: number) { amount <= ctx.limit } }` 中，宿主必须提供 `online`，可选择是否覆盖 `fast`。零参写 `accepting { not ctx.paused }`，调用仍写 `[guard accepting]`。

[退款审核](../examples/models/features/guard-defaults.sc)先用纯谓词检查不可绕过的金额范围，再由两个可替换的守卫决定是否免审。

```sc
// The model rejects invalid amounts even when the host approves every refund.
machine RefundDesk {
  context { limit: number = 50 paused: boolean = false }
  events { SET_LIMIT(amount: number) PAUSE REQUEST(amount: number) }

  predicate valid(amount: number) { amount > 0 and amount <= 1000 }
  guards {
    accepting { not ctx.paused }
    fast(amount: number) { amount <= ctx.limit }
  }

  initial Ready
  state Ready {
    on SET_LIMIT [valid(event.amount)] assign { limit = event.amount }
    on PAUSE assign { paused = true }
    on REQUEST [not valid(event.amount)] -> Invalid
    on REQUEST [guard accepting and guard fast(event.amount)] -> Approved
    on REQUEST -> Review
  }
  final Invalid
  final Approved
  final Review
}
```

默认情况下，金额 50 直接批准，51 转人工。发送 `SET_LIMIT(60)` 后再请求 51，改为直接批准。宿主可提供 `fast: () => false` 强制转人工。即使两个守卫都返回真，金额 0 或 1001 仍进入 `Invalid`。

- 默认体是严格布尔条件。可用带类型的形参、局部模式绑定、转移前的机级 `ctx`、构造器和纯谓词，支持 `is … if …`。状态的 `where { … }` 收窄不会传进默认体。
- 在调用点显式传入事件字段或状态参数。默认体不捕获 `event`、`input` 或 `facts`，不能调用宿主、其他守卫或规则集。内建 `toBe` 只作直接守卫叶子，默认体内用 `==`。
- 绑定时选定一个实现。到达调用时才从左到右各求值一次实参。显式覆盖返回 `false` 或抛错都不会再执行默认体。见[双入口接线](EMIT-PKG.md#宿主守卫的默认绑定)和 [ADR 0023](adr/0023-default-guards.md)。

### 调用结果与分支条件

[库存预留](../examples/models/features/stock-reservation.sc)只需用查询结果决定下一步。在 `invoke` 的成功分支写 `onDone -> match event.output`，无需为整份回复声明上下文字段。库存充足时直接预留，库存不足时只保存数量供后续议价。成功交付 `Result.Err` 仍进匹配，调用失败走 `onError`，取消调用不补发事件。

```sc
machine StockReservation {
  context { requested: number = 3 available: number = 0 }
  events { ACCEPT(units: number) CANCEL }
  actors { stock: Promise<Result<number, string>> fails unknown }
  actions { reserve(units: number) reject(reason: string) }

  facts(event: ACCEPT) { positive = event.units > 0 }
  ruleset offer(event: ACCEPT) -> Option<number> {
    | event.type == "ACCEPT" => Option.Some(event.units)
    | _ => Option.None
  }

  initial Checking
  state Checking {
    invoke stock {
      onDone -> match event.output {
        | Result.Ok(n) if n >= ctx.requested => Reserved / reserve(ctx.requested)
        | Result.Ok(n) => Availability assign { available = n }
        | Result.Err(reason) => Refused / reject(reason)
      }
      onError -> Offline
    }
    on CANCEL -> Cancelled
  }
  choice Availability {
    match ctx.available {
      | _ if ctx.available > 0 => Partial
      | _ => SoldOut
    }
  }
  state Partial {
    on ACCEPT -> match offer(event) {
      | Option.Some(n) if facts.positive and n <= ctx.available => Reserved / reserve(n)
      | _ => Partial
    }
    on CANCEL -> Cancelled
  }
  final Reserved
  final SoldOut
  final Refused
  final Offline
  final Cancelled
}
```

- **选择值**。`on ACCEPT -> match offer(event)` 选择规则集，`choice` 可选规则集或 `ctx.*`。`invoke` 的 `onDone` 只允许直接匹配 `event.output`，类型取 Actor 成功值或子机声明的输出。可在箭头前加[转移守卫](#转移守卫)，如 `onDone [guard ready and !guard locked] -> match event.output`。先判守卫，再读一次选择值。`onError`、无输出的子机和容器完成不提供这种匹配。
- **分支条件**。三处都可以写 `模式 if 条件 => 目标`。先匹配，再用本臂绑定计算条件。条件为假便继续尝试下一臂。外层模式绑定可在本臂条件和右侧读取。条件内部 `is` 新引入的绑定只供它自己的 `if` 使用。分支条件不会改写上下文，也不替代状态进入约束。
- **可选字段**。用 `{ memo } if memo is string` 将本次捕获的 `memo` 作为必填字符串传给目标或动作。详见[本臂收窄](#用-if-收窄本臂绑定)。
- **覆盖与执行**。带条件的分支不计入穷尽性证明，连 `_ if ...` 也要有后备分支。删掉第二个 `Result.Ok(n)` 或 `Availability` 中的无条件 `_` 都会报错。传参、赋值和动作实参读取本次决策前的快照，进入目标后才读到更新。两种转移 `match` 允许动作，`choice` 禁止动作和重入。
- **验证**。CLI `eval` 和浏览器规则求值可核对 `offer` 与 `facts.positive`。例如库存为 2 时，接受 3 件仍得 `Option.Some(3)`，实际 Actor 因 `n <= ctx.available` 不成立而留在 `Partial`。转移由 v6 Actor 执行。

### 纯路由与容器完成

进入时立即分流用 `choice`。普通状态的 `always` 无事件转移是[非目标（Non-Goal）](adr/0015-single-target.md)。`always` 仍可作标识符。`after 0ms` 会安排定时器，退出状态时仍可取消。

`choice` 可作初态或转移目标。进入后立即按顺序匹配，选中第一条命中分支，无需等待事件或启动定时器。[支付路由](../examples/models/features/payment-routing.sc)先决定是否需要审核，审核通过或免审后再按金额分流。

```sc
machine PaymentRouting {
  input { amount: number ticket: string }
  context {
    amount: number = input.amount
    ticket: string = input.ticket
    receipt: string | null = null
  }
  events { APPROVE DECLINE CHARGED ARCHIVED }
  actions { notify }
  ruleset needsReview -> boolean {
    | ctx.amount > 100 => true
    | _ => false
  }

  initial Check
  state Check {
    initial Route
    choice Route {
      match needsReview {
        | true => Review(ctx.amount)
        | false => Accepted
      }
    }
    state Review(amount: number) {
      on APPROVE -> Accepted
      on DECLINE -> Rejected
    }
    final Accepted
    onDone -> Price
  }
  choice Price {
    match ctx.amount {
      | 0 => Complete assign { receipt = ctx.ticket }
      | _ => Processing
    }
  }
  parallel Processing {
    region billing {
      initial Charging
      state Charging { on CHARGED -> Paid }
      final Paid
    }
    region records {
      initial Archiving
      state Archiving { on ARCHIVED -> Filed }
      final Filed
    }
    onDone -> Complete assign { receipt = ctx.ticket } / notify
  }
  final Complete
  final Rejected
}
```

- **选择值**。每次进入只求值一次，所有模式复用结果。写规则集名（`match needsReview`）或以 `ctx.` 开头的字段路径（`match ctx.amount`）。连续路由沿用触发事件。业务与内部事件保留载荷。初始进入、计时、容器完成和调用结束时没有业务事件，选用无事件表、显式传 `Option.None` 或读取上下文。若要使用调用结果，先在 `onDone` 中匹配 `event.output` 或写入上下文。
- **规则集兜底**。普通 `first` 规则集缺少 `_` 兜底时，校验器会在声明处发出警告（Warning）。如果 `choice` 用它作选择值，还会在引用处报错（Error）。可选事件表改用 `Some` 全覆盖臂与 `None`。外层路由穷尽不能代替表内穷尽。
- **确定目标**。路由分支须覆盖所有可能结果。布尔值可列出 `true` 和 `false`，开放的数值或可选字段需在最后加 `_`。限定载荷的模式如 `Outcome.Fail("timeout")` 只覆盖该变体的一部分。校验器拒绝没有出口的路由环。
- **传参与赋值**。可写 `| Outcome.Fail(reason) => Failed(reason) assign { lastError = reason }`。目标实参和补丁右值共享本次路由开始时的快照，原子应用浅补丁后须满足目标及其他激活状态的 `where`。纯路由禁止 `/ 动作`。需要动作时可用事件 `on MSG -> match pickMood` 或容器完成转移。
- **完成条件**。复合态 `Check` 进入自己的直接终态 `Accepted` 时才走 `onDone`，拒绝则直接退出到 `Rejected`。金额为零时直接完成。其余订单需等待 `Processing` 的两个区域都到达终态，`CHARGED` 与 `ARCHIVED` 先后顺序不限，最后才执行 `notify`。
- **完成转移**。可写 `onDone [guard ready] -> Target(arg) assign { key = value } / action`。按声明顺序尝试，无守卫分支须放最后。原子态不可声明 `onDone`。容器完成没有 `invoke` 成功时的 `event.output`，嵌套终态也不能声明输出。

Mermaid 用 `<<choice>>` 标记路由节点，出边列出选择值和模式，容器完成边标出 `onDone`。这两种语法仅支持 v6。

### 同目录子机调用

[结账示例](../examples/models/features/child/child-checkout.sc)从主通道开始扣款。收到 `SWITCH` 时，父机离开 `charging`，取消主通道的调用，再通过备用通道发起一次独立调用。

```sc
// Generate this module with emit-pkg. Bind each alias to its own PaymentFlow logic.
machine Checkout {
  input { orderId: string }
  context {
    id: string = input.orderId
    receipt: string | null = null
  }
  output: string | null
  events { SWITCH }

  initial charging
  state charging {
    invoke primary: PaymentFlow(orderId: ctx.id) {
      onDone -> finished assign { receipt = event.output }
    }
    on SWITCH -> retry
  }
  state retry {
    invoke backup: PaymentFlow(orderId: ctx.id) {
      onDone -> finished assign { receipt = event.output }
    }
  }
  final finished output ctx.receipt
}

machine PaymentFlow {
  input { orderId: string }
  context {
    id: string = input.orderId
    receipt: string | null = null
  }
  output: string | null
  actors { charge(orderId: string): Promise<string> }

  initial charging
  state charging {
    invoke charge(ctx.id) {
      onDone -> paid assign { receipt = event.output }
      onError -> failed
    }
  }
  final paid output ctx.receipt
  // Both final states complete the child and trigger the parent's onDone.
  final failed output null
}
```

- **选择调用形式**。本机 `actors` 用位置参数，如 `invoke charge(ctx.id)`。子机调用必须在冒号前写别名，之后写同目录的机器名。可拆成同目录的 `Checkout.sc` 和 `PaymentFlow.sc`，不支持跨目录、自调用或间接循环。向 MCP 提交独立文本时应包含两台机器。
- **传参**。`orderId` 是子机 `input` 的字段名，`ctx.id` 是父机提供的值。多个实参用逗号分隔，顺序不限，每个字段恰好提供一次且类型相容。子机没有输入时可写 `invoke job: Empty { onDone -> finished }`。
- **绑定**。同一父机可以在多处复用别名，不能将同一别名指向不同子机。宿主按 `children.primary`、`children.backup` 分别传入 `implementPaymentFlow(...)` 返回的逻辑。每次调用创建新实例。父子同名动作各自绑定。跨机共享的 ADT 和 Newtype 在模块顶层声明一次。
- **完成**。子机到达任一顶层终态都会触发父机调用的 `onDone`。示例中扣款拒绝由子机处理，`final failed output null` 使父机收到 `event.output` 为 `null`。只有子机声明了 `output` 才能读取完成值。调用本身报错时在 `onError` 中处理类型为 `unknown` 的 `event.error`。退出调用状态或停止父机都会停止仍在运行的子机。

仅 [`emit-pkg` 生成 v6 组合](EMIT-PKG.md#按别名绑定子机)。单文件或目录 `generate` 选中任何含子机调用的机器都会在写入前整体报错并提示 `emit-pkg`。拆分后可单独 `generate PaymentFlow.sc`。

### 超时、无目标转移、重入与历史

[文档编辑器](../examples/models/features/document-editor.sc)在打开四分钟后提醒，五分钟后暂停。先发送 `REVIEW` 进入检查步骤，再发送 `PAUSE`。此时选择不同的恢复事件，可以观察两种历史的区别。

```sc
machine DocumentEditor {
  context { dirty: boolean = false }
  events { EDIT REVIEW PAUSE RESTART RESUME_PAGE RESUME_STEP }
  actions { warn review }

  initial Active
  state Active {
    initial Draft
    tags "open", "editable"
    history shallow page -> Draft
    history deep step -> Draft
    on PAUSE -> Paused
    on EDIT assign { dirty = true }
    after 4m / warn
    timeout 5m -> Paused

    state Draft {
      initial Write
      state Write { on REVIEW -> Check }
      state Check {
        entry review
        on RESTART -> Check reenter
      }
    }
  }
  state Paused {
    on RESUME_PAGE -> Active.page
    on RESUME_STEP -> Active.step
  }
}
```

| 操作                           | 结果                                                                |
| ------------------------------ | ------------------------------------------------------------------- |
| 在 `Active` 内发送 `EDIT`      | 只更新 `dirty`，保留当前步骤和原定的超时时间                        |
| 在 `Check` 内发送 `RESTART`    | 退出并重新进入 `Check`，再次运行 `review`。外层 `Active` 的计时继续 |
| 从 `Paused` 发送 `RESUME_PAGE` | 浅历史恢复直接子态 `Draft`，从其初态 `Write` 开始                   |
| 从 `Paused` 发送 `RESUME_STEP` | 深历史恢复到暂停前的 `Draft.Check`，再次运行 `review`               |

- **计时**。普通 `state` 最多声明一次 `timeout`，可与多条 `after` 共存。两者都在进入时开始计时，离开时取消，重新进入时重新计时。写法如 `timeout 30s [guard expired] -> Paused`。守卫只在到期时判断一次。此处是状态超时，不能写在 `invoke` 内。
- **计时事件**。XState v6 生成代码向守卫、转移动作和状态钩子提供的 `after` 事件名为 `xstate.after.<延迟>.<状态路径>`。延迟取毫秒数或声明的名称，路径包含机器名，例如 `xstate.after.5.Clock.top.a`。
- **无目标转移**。省去整个 `-> 目标`，直接写 `assign`、`/ 动作` 或两者。直连事件、`after`、`timeout`、容器完成和调用分支均可使用。命中后不退出当前活动状态，赋值仍要满足它们的 `where`。普通无参复合态指向自身时，子态可能回到初态。若只想执行动作并保留活动子态，用无目标转移。所有 `match` 和 `choice` 的分支必须有目标。
- **显式重入**。在目标和实参之后、赋值与动作之前写 `reenter`。例如把 `on RESTART -> Check reenter` 改为普通自转移 `on RESTART -> Check`，就不会重新执行 `review`。重入参数化状态必须传全参数。不能用 `reenter` 指向 `choice` 或 `history`，也不能在纯路由分支上使用。
- **历史与回退**。在复合 `state` 或 `region` 内声明历史，必须指定同层的非历史回退目标。可用 `initial step` 或转移进入历史，尚无记录时按示例回退到 `Draft`。beta.14 只恢复节点，不回滚上下文，也不保存状态参数。浅历史要求可恢复的直接子态无参数，更深层可由 `initial` 传参。深历史要求可恢复的后代都无参数。进入历史不能跳过祖先的必填参数，并须满足所有可能恢复状态的 `where`。
- **标签与图示**。`state` 和 `parallel` 可用 `tags` 声明逗号分隔的字符串。宿主用 `actor.getSnapshot().hasTag("open")` 查询，编辑期间为真，暂停时为假。Mermaid 把标签和无目标效果（`targetless`）写在状态说明中，箭头标出 `timeout`、`reenter` 和历史回退（`fallback`）。

### 公开事件、内部事件与对外通知

[付款通知](../examples/models/features/receipt-notice.sc)把一次付款分成两个步骤。宿主发送 `PAY`，机器进入 `Checking` 后处理内部事件 `CONFIRM`，再通知订阅者 `Paid`。宿主只需发送一次事件。

```sc
machine ReceiptNotice {
  events { PAY(id: string) }
  internalEvents { CONFIRM(id: string) }
  emitted { Paid(id: string) }

  initial Ready
  state Ready {
    on PAY -> Checking / raise CONFIRM(event.id)
  }
  state Checking {
    on CONFIRM -> Done / emit Paid(event.id)
  }
  final Done
}
```

在宿主中先注册监听器，再启动 Actor。下面假定已导入 XState 的 `createActor` 和生成的工厂。

```ts
const actor = createActor(implementReceiptNotice({}))
actor.on("Paid", (event) => console.log(event.id))
actor.start()
actor.send({ type: "PAY", id: "42" })
```

| 声明             | 谁触发                             | 谁接收                                        |
| ---------------- | ---------------------------------- | --------------------------------------------- |
| `events`         | 宿主调用 `actor.send`              | 本机 `on PAY`                                 |
| `internalEvents` | 本机执行 `raise CONFIRM(event.id)` | 本机 `on CONFIRM`                             |
| `emitted`        | 本机执行 `emit Paid(event.id)`     | 宿主通过 `actor.on("Paid", ...)` 注册的监听器 |

- **处理顺序**。当前转移完成后，机器按入队顺序处理 `raise` 的内部事件，再处理下一条外部事件。示例中的 `CONFIRM` 由新状态 `Checking` 处理。`emit` 不触发本机转移。避免无条件地再次触发同一内部事件，这类循环可能让当前处理无法结束。
- **调用位置**。可在 `entry`、`exit` 和允许动作的转移中混写宿主动作、`raise` 和 `emit`，用逗号分隔。纯 `choice` 分支禁止动作。无载荷时直接写 `raise NEXT` 或 `emit Saved`。单独写 `emit(id)` 表示调用名为 `emit` 的宿主动作。
- **载荷**。同一机器的三类事件不能重名。字段名不可重复，`type` 留给事件名。按声明顺序传入数量、类型匹配的实参。在 `on` 中可直接读取当前事件的字段。钩子里的业务字段可能为 `undefined`，定时和容器完成转移不能读取业务事件载荷。转移动作读取赋值前的上下文。
- **边界**。生成的 TypeScript 类型拒绝从外部发送 `CONFIRM` 或 `Paid`。宿主仍需校验来自网络等外部来源的数据。Mermaid 用 `internal` 标出内部触发器，并区分 `raise`、`emit` 和宿主动作。

### 操作契约与命名延迟

[支付查询](../examples/models/features/payment-check.sc)从 `Idle` 接收 `LOOKUP(orderId)`。宿主提供查询、记录和计时实现。可用[模拟时钟测试](../packages/statechart-compiler/tests/control-consumer.mts.txt)中的本地 Promise 复现以下路径。

- **查获与查无**。这个例子保留完整回复，并用容器完成转移执行登记。`onDone` 将 `event.output` 写入 `ctx.result` 并进入 `Routing`。初始路由 `Classify` 立即匹配该值。`Result.Ok(Option.Some("R-42"))` 把凭据写入 `ctx.receipt` 并进入子终态 `Saved`，随后容器的 `onDone` 读取更新后的凭据，调用 `record` 并进入 `Found`。`Result.Ok(Option.None)` 直接进入 `Missing`。因 `ctx.result` 初值为 `null`，穷尽匹配还须覆盖这一分支，正常的 `Reply` 不会命中它。
- **业务拒绝**。成功交付 `Result.Err(Declined("blocked"))` 同样走 `onDone`。嵌套模式把原因写入 `ctx.reason`，进入 `DeclinedPayment`，无需重试。
- **调用异常**。Promise 首次被拒绝后，`onError` 转入 `Retry`，等待 1500 毫秒后用原订单号再查一次。第二次被拒绝则进入 `Failed`。
- **超时与取消**。单次调用超过 `deadline` 进入 `TimedOut`。在 `Checking` 或 `Waiting` 发送 `CANCEL` 进入 `Cancelled`。退出状态会中止挂起的调用或取消重试计时器，迟到的回复不会触发记录。

```sc
services { Billing Audit }
error LookupError
error Declined(reason: string)
type Reply = Result<Option<string>, Declined>

machine PaymentCheck {
  context {
    orderId: string = ""
    result: Reply | null = null
    receipt: string = ""
    reason: string = ""
    retries: number = 0
    waitMs: number = 1500
  }
  events { LOOKUP(orderId: string) CANCEL }
  actors { lookup(orderId: string): Promise<Reply> fails LookupError requires Billing, Audit }
  actions { record(receipt: string) requires Audit }
  delays { retry deadline }

  initial Idle
  state Idle {
    on LOOKUP -> Checking assign { orderId = event.orderId }
  }
  state Checking {
    invoke lookup(ctx.orderId) {
      onDone -> Routing assign { result = event.output }
      onError -> Retry
    }
    timeout deadline -> TimedOut
    on CANCEL -> Cancelled
  }
  state Routing {
    initial Classify
    choice Classify {
      match ctx.result {
        | null => Failed
        | Result.Ok(Option.Some(id)) => Saved assign { receipt = id }
        | Result.Ok(Option.None) => Missing
        | Result.Err(Declined(why)) => DeclinedPayment assign { reason = why }
      }
    }
    final Saved
    onDone -> Found / record(ctx.receipt)
  }
  choice Retry {
    match ctx.retries {
      | 0 => Waiting
      | _ => Failed
    }
  }
  state Waiting {
    after retry -> Checking assign { retries = 1 }
    on CANCEL -> Cancelled
  }
  final Found
  final Missing
  final DeclinedPayment
  final Failed
  final TimedOut
  final Cancelled
}
```

- **服务**。在第一台机器之前写 `services { Billing Audit }`，名称用空白分隔，同目录可共享。单独向浏览器或 MCP 提交文本时，包含用到的服务和类型声明。
- **Actor**。`lookup` 的成功值为 `Reply`。`fails LookupError` 指定 Effect 实现的业务失败类型。省略 `fails` 时 `E = never`，实现必须处理掉 `Effect.fail(...)`，或显式声明失败类型。允许任意业务失败时写 `fails unknown`。`unknown` 和 `never` 都是受保护的内建类型。省略 `requires` 时 `R = never`。
- **调用结果**。即使省略 `fails`，仍可写 `onError`。普通宿主的最后一个参数为 `AbortSignal`，返回的 Promise 被拒绝时，`event.error` 为 `unknown`。Effect 的业务失败、缺陷和自中断经 `EffectFailure<E>` 进入 `onError`，原始 Cause 保留在包装中。父机取消调用时执行清理，不补发 `onDone` 或 `onError`。成功交付 `Result.Err(...)` 走 `onDone`。
- **Action**。`record` 在普通宿主中同步返回 `void`。Effect 动作须自行处理业务失败。需要让状态机决定如何恢复时，用 Actor 和 `onError`。
- **依赖上限**。Actor 在可选的 `fails` 之后、Action 在名称或参数列表之后写 `requires`。多个服务用逗号分隔，不可重复。它限定 Effect 实现可向宿主请求的业务服务，省略时上限为空。机器合并各实现和子机别名仍需外部提供的依赖。闭包访问和内部已提供的服务不受此约束。Pure 入口只检查声明，宿主自行接线。见[绑定契约](EMIT-PKG.md#读取绑定契约)。
- **Guard 和 Delay**。两者都是同步纯函数，不声明 `requires` 或 `fails`。守卫返回布尔值。命名延迟接收 `{ context, event }`，返回毫秒数，例如 `delays: { retry: ({ context }) => context.waitMs, deadline: () => 4000 }`。进入状态时计算计时长度。写 `after retry` 或 `timeout deadline`，不带括号。固定时长仍可直接写 `after 500ms`。
- **旧名称**。换行不能分隔声明。`actions { log requires Audit }` 只声明一个动作。若原有无参动作名为 `requires`，把它放在区块首尾。守卫和延迟中的 `requires` 也应放在区块首尾。动作、守卫或延迟列表中间的无参 `fails` 仅在后接一个与可见类型（内建、模块或机内类型）同名的裸名称时会被判为误写的子句。若后一个声明带参数或服务要求，仍把 `fails` 作为名称。`failure` 无此限制。遇到歧义可拆成 `actions { log } actions { fails } actions { Declined }`，守卫和延迟同理。

仅 `emit-pkg --effect` 需要为 `requires` 提及的服务提供宿主映射。在模块目录的 `stateclause.module.json` 中指定宿主包、导出的服务值和版本。下例使用示意包名。多个服务引用同一包时版本必须一致。生成的绑定复用该包导出的值，避免重新创建服务身份。普通 `generate` 和 `emit-pkg` 不需要此文件。

```json
{
  "services": {
    "Billing": { "module": "@shop/services", "export": "PaymentGateway", "version": "^1.0.0" },
    "Audit": { "module": "@shop/services", "export": "Audit", "version": "^1.0.0" }
  }
}
```

### 折扣查询与订单校验（v6）

```sc
error PaymentDeclined(reason: string)
error Timeout
type PaymentError = PaymentDeclined | Timeout

machine OrderCheck {
  input { member: boolean amount: number expired: boolean }
  context {
    member: boolean = input.member
    amount: number = input.amount
    expired: boolean = input.expired
    percent: number = 0
    reason: string = ""
  }
  output: Result<number, PaymentError>

  ruleset discount -> Option<number> {
    | ctx.member => Option.Some(10)
    | _ => Option.None
  }
  ruleset check -> number fails PaymentError {
    | ctx.expired => Result.Err(Timeout())
    | ctx.amount > 500 => Result.Err(PaymentDeclined("limit"))
    | _ => Result.Ok(ctx.percent)
  }

  initial Lookup
  choice Lookup {
    match discount {
      | Option.Some(rate) => Review assign { percent = rate }
      | Option.None => Review
    }
  }
  choice Review {
    match check {
      | Result.Ok(rate) => Accepted assign { percent = rate }
      | Result.Err(PaymentDeclined(why)) => Declined assign { reason = why }
      | Result.Err(Timeout()) => Expired
    }
  }
  final Accepted output Result.Ok(ctx.percent)
  final Declined output Result.Err(PaymentDeclined(ctx.reason))
  final Expired output Result.Err(Timeout())
}
```

把[完整示例](../examples/models/features/order-check.sc)保存到独立目录。未过期且金额为 500 时，会员得到 `Result.Ok(10)`，非会员查无折扣，沿用初值并得到 `Result.Ok(0)`。金额为 501 时返回 `Result.Err(PaymentDeclined("limit"))`。过期优先返回 `Result.Err(Timeout())`。

`match` 与 `choice` 每次决策只求值一次。`Result.Err(PaymentDeclined(why))` 把原因绑定给当前分支。写成 `PaymentDeclined("limit")` 只能覆盖该原因。无参错误的构造与位置模式都要写 `Timeout()`，`Result.Err(Timeout)` 会把任意错误绑定给名为 `Timeout` 的变量。Actor 成功交付 `Result.Err(...)` 时仍走 `onDone`。

若嵌套模式中的裸绑定与可见的零参名义错误同名，`ambiguous-error-binding` 会定位到该名字。未读取时校验报错（Error），`statechart-cli check` 退出码为 1。仅匹配超时写 `Result.Err(Timeout())`，忽略任意错误写 `Result.Err(_)`。若在条件或分支结果中读取了该绑定，校验只发警告（Warning），可将其改为 `problem` 并同步引用。[编辑器快速修复](VSCODE.md)不会自动改变原有匹配。

### 导出推理事实

`toReasonerFacts` 将标量结果或派生字段导出为 `[subject, 标量]`，扁平的带标签值导出为 `[subject, 标签, ...标量载荷]`。默认主体为 `"user"`，例如 `Option.Some(10)` 导出 `["user", "Some", 10]`，`Option.None` 导出 `["user", "None"]`。派生字段本身为 `undefined` 时省略对应的 `fact_` 事实。

`null`、非有限数、载荷中的 `undefined` 或嵌套对象无法无损表示。`Result.Err(PaymentDeclined("limit"))` 和 `Result.Err(Timeout())` 的 `error` 均为对象，整个导出抛出 `TypeError`。原始轨迹仍保留完整结果、派生事实和命中分支。

## 8. 模式匹配写法速查

| 模式               | 示例                             | 说明                                                    |
| ------------------ | -------------------------------- | ------------------------------------------------------- |
| 通配符             | `_`                              | 匹配任意值且不绑定变量                                  |
| 字面量 / `null`    | `"ok"`、`100`、`true`、`null`    | 精确匹配                                                |
| ADT 构造器（位置） | `Mood.Upset(reason, _)`          | 按顺序绑定 `reason`，忽略第二个字段                     |
| ADT 构造器（具名） | `Mood.Upset(reason: r)`          | 按字段名匹配并绑定到 `r`                                |
| 可选值             | `Option.Some(id)`、`Option.None` | 前者绑定值，后者匹配无值                                |
| 嵌套成功值         | `Result.Ok(Option.Some(id))`     | 仅匹配成功且查到值的情况                                |
| 名义错误           | `Result.Err(Declined(why))`      | 匹配拒绝并绑定原因                                      |
| 无参错误           | `Result.Err(Timeout())`          | 保留括号，去掉括号会把任意错误绑定到 `Timeout`          |
| 记录解构           | `{ score, note }`                | 要求自有字段并同名绑定。`{ score: 0 }` 对字段做嵌套匹配 |

模式顶层的裸名字会按构造器解析。`fee => Paid` 不能绑定数值结果，`number` 只检查类型。若目标状态需要这个数值，可以返回带载荷的变体，再用 `Option.Some(fee) => Paid(fee)` 这类模式传参。CLI `eval` 输入中 `Option.Some(3)` 应写成 `{"_adt":"Option","_tag":"Some","value":3}`，少了 `_adt` 可能直接进入兜底。

事件转移按[声明的输入槽](#单一业务输入)写 `on EVENT -> match 规则名(event)`、`match 规则名(ctx.policy)` 或 `match 规则名(event, ctx.policy)`，可选事件槽显式传 `Option.Some(event)` 或 `Option.None`，无输入槽时只写 `match 规则名`。只需分流时用 [`onDone -> match event.output`](#调用结果与分支条件)。需要保留回复时，可像[支付查询](../examples/models/features/payment-check.sc)一样在 `onDone` 用 `assign` 保存结果，再在 `choice` 中匹配上下文字段。[雾港回声](../examples/models/fog-harbor/fog-harbor.sc)演示了如何根据调查进度更新目标并区分线索缺失和解码失败。

### 用 `if` 收窄本臂绑定

[OfferDesk](../skills/stateclause/examples/offer-desk.sc) 接受 `Offer = { cents: number, memo?: string }`，显示动作要求 `show(text: string)`。在 `on FILE -> match incoming(event)` 中写 `{ cents, memo } if cents > 0 and memo is string => Reviewing(cents, memo)`，再用 `_ => Invalid` 收尾。`Reviewing` 可以直接在 `entry` 调用 `show(input.memo)`。

| 正金额的输入                    | 匹配与结果                                                    |
| ------------------------------- | ------------------------------------------------------------- |
| `{ cents: 1 }`                  | 没有自有 `memo` 键，记录模式失败，不计算条件。                |
| `{ cents: 1, memo: undefined }` | 记录模式成功，`memo is string` 失败。这个输入需在宿主中构造。 |
| `{ cents: 1, memo: "" }`        | 空串通过类型检查，调用一次 `show("")`。                       |

`ruleset` 的 `is … if`、两种 `match` 和 `choice` 遵循同一规则。沿 `if` 最外层的 `and` 从左到右，成功的 `is` 检查只收窄被检查的局部绑定，供后续条件和同一臂的返回值、传参或赋值使用。例如 `code is Option.Some(_) and code.value > 0` 可以安全读取载荷。括号可分组，`or` 或 `not` 内的判断不会向外证明类型。换臂、同名遮蔽或重新读取 `event.offer.memo` 都不能沿用 `memo` 的证明。

若 Union 中某个 Struct 没有声明 `memo`，宿主仍可传入带这个额外键的对象。对 `unknown` 或 `object` 做 ADT 或 Newtype 匹配时，标签也不能保证载荷类型。先捕获值，再显式检查。例如写 `{ item: { memo } } if memo is string` 或 `{ item: Answer.Present(memo) } if memo is string`，右侧传 `memo`。

## 9. 常见报错速查

| 报错关键词                                        | 原因                                                    | 怎么改                                                                          |
| ------------------------------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `Unbound identifier 'xxx' in action`              | `match` 分支动作里用了当前分支没绑定的变量名            | 确认变量名与左侧模式括号里的名字一致，或改用 `ctx.*`/`event.*`/`facts.*`/字面量 |
| `Non-exhaustive match` 或 `Non-exhaustive choice` | 缺少变体或只列出带 `if` 的分支                          | 补齐无条件分支或加 `\| _ => ...`                                                |
| `possibly-undefined`                              | 可能缺值的表达式传给了必填槽位                          | 用 `if memo is string` 检查并传递同一个绑定，或让接收方处理 `undefined`         |
| `Cyclic dependency in facts: ...`                 | `facts` 里出现循环引用（如 `a` 依赖 `b`，`b` 依赖 `a`） | 拆开或改为单向依赖                                                              |
| `Duplicate fact 'xxx'`                            | 同一台机器里写了两个同名 `fact`                         | 改名或合并                                                                      |
| `empty-host-parameters`                           | 无参声明多写了空括号                                    | 写 `actors { fetch: Promise<number> }`、`guards { ready }`、`actions { log }`   |
| `empty-host-arguments`                            | 无参调用多写了空括号                                    | 写 `invoke fetch { onDone -> Done }`、`[guard ready]`。保留 `Timeout()` 的括号  |
| `missing-assign-comma`                            | `assign` 的相邻字段间缺少逗号                           | 在提示的字段名前加逗号，例如 `assign { a = 1, b = 2 }`                          |
| `nested-assign-target`                            | 在赋值左侧写了路径                                      | 只写顶层字段名。要更新记录中的字段时，先由宿主构造新记录再整体赋值              |
| `assign-record-literal`                           | 赋值右侧写了记录字面量                                  | 若事件携带完整记录，可写 `assign { profile = event.profile }`                   |
| `missing-rule-arm-separator`                      | 带值规则的后续条件缺少分隔符                            | 按原分支边界在下一条件前补 `\|`                                                 |
| `static-numeric-expression`                       | 在初态实参或上下文默认值中使用算式或数值分组            | 改用字面量，或移到运行时计算                                                    |
| `numeric-operand`                                 | 运算或普通值分组中出现非数值                            | 检查类型，先处理可能缺失的字段                                                  |
| `non-finite-number` 或 `non-finite-duration`      | 数字字面量或换算为毫秒的固定时长溢出                    | 缩小数值或调整单位                                                              |
| `division-by-zero`                                | 除数可静态确定为零                                      | 修正除数。动态除法先判断分母                                                    |
| `must declare return type 'number'`               | `sum`、`max` 或 `count` 返回类型不是 `number`           | 把 `->` 后改成 `number`                                                         |
| `Unreachable rule arm after wildcard '_'`         | `first` 规则集里 `_` 后面又写了分支                     | 把 `\| _ => ...` 移到最后一行                                                   |
| `Cannot redeclare built-in type`                  | 顶层或机内类型名与内建类型相同                          | 改用业务名称并更新指向它的引用，保留真正的内建类型引用                          |
| 保留字段 `_tag` / `_adt` 报错                     | 在 Struct 的字段名中用了保留名                          | 改用其他字段名                                                                  |
