# StateClause

用 StateClause 把决策规则和状态转移写在同一份 `.sc` 文件里，生成 XState v6 的 TypeScript 代码和 Mermaid 图。比如，订单金额超过 100 时交给人工审核，其余自动通过。

```sc
machine Order {
  events { SUBMIT(amount: number) }
  ruleset route(event: SUBMIT) -> "manual" | "auto" {
    | event.amount > 100 => "manual"
    _ => "auto"
  }
  initial Draft
  state Draft {
    on SUBMIT -> match route(event) {
      | "manual" => Review
      | "auto" => Approved
    }
  }
  final Review
  final Approved
}
```

`(event: SUBMIT)` 限定规则可接收的事件，`route(event)` 显式传入当前事件。无输入槽的规则省略两处括号。还可以传一个业务值，如 [ReviewDesk](examples/models/features/rule-inputs.sc) 的 `route(event, ctx.policy)`。见[事件输入域](docs/DSL-SYNTAX.md#事件输入域)和[可运行示例](examples/models/features/rule-event-domains.sc)。[BidWindow](examples/models/features/optional-events.sc) 用 [`Option<BID | REVISE>`](docs/DSL-SYNTAX.md#显式可选事件域) 让新报价与超时共用一张表。

生成 `order.machine.ts` 后，宿主只需发送订单金额。将 `150` 改为 `100`，结果就从 `Review` 变为 `Approved`。

```ts
import { createActor } from "xstate"
import { implementOrder } from "./order.machine.ts"
const order = createActor(implementOrder({})).start()
order.send({ type: "SUBMIT", amount: 150 })
console.log(order.getSnapshot().value) // Review
```

**在本地运行**　按[本地开发](#本地开发)安装依赖并构建。在仓库根目录把两段代码分别保存为 `order.sc` 和 `run.ts`，再运行以下命令。示例借用编译器包已安装的 XState。

```bash
demo=packages/statechart-compiler/dist/demo
node packages/statechart-compiler/dist/cli/main.mjs generate order.sc -d "$demo"
cp run.ts "$demo/"
node "$demo/run.ts"
```

编辑本地 `.sc` 文件时，可安装 [VS Code 桌面扩展](apps/vscode/README.md)，在编辑器中查看诊断并跳转到事件声明。

## 更多示例

第一次使用可以从[交通灯](examples/models/basics/traffic-light.sc)了解状态转移，再看[订单风控](examples/models/basics/risk-order.sc)的模式匹配，以及[情绪输入](examples/models/basics/emotion-intake.sc)的多规则聚合。[支付凭据](examples/models/features/payment-receipt.sc)演示如何从机器输入初始化订单号，用 `assign` 保存调用结果并从终态返回凭据。

[支付状态](examples/models/features/payment-status.sc)演示两种数据的区别。失败原因通过 `Failed(event.reason)` 传入，离开该状态后失效。凭据由 `assign` 写入共享上下文，`Settled where { receipt: string }` 要求进入时已有字符串凭据。参见[机器与状态数据术语](docs/GLOSSARY.md)和[状态输入与约束](docs/DSL-SYNTAX.md#状态输入与-typestate-约束)。

[完整语法示例](examples/models/features/full-syntax-tour.sc)的 `scoreDelta` 用 `(event.score + level) / 2 - level` 计算调整量。升级旧规则时，从第二臂起在每个条件前补 `|`。首臂与兜底 `_` 前仍可省略。见[数值表达式](docs/DSL-SYNTAX.md#数值表达式)与[分臂迁移](docs/DSL-SYNTAX.md#带值规则的分臂迁移)。

用 [纯谓词](docs/DSL-SYNTAX.md#纯谓词) 封装判断，如 `predicate stale(sent: number, today: number) { sent != today }`。转移只组合具名判断，如 `[stale(event.day, ctx.day) or not guard alive(event.by)]`。单个字段与字面量判等可写 `[toBe(event.ready, true)]`。旧宿主调用 `[online]` 需迁移为 `[guard online]`。

[费用审核](examples/models/features/expense-review.sc)先用组合守卫检查锁定状态和凭证，再用 `[ruleset needsReview(event)]` 判断是否超限。见[转移守卫](docs/DSL-SYNTAX.md#转移守卫)。

[退款审核](examples/models/features/guard-defaults.sc)用 `guards { fast(amount: number) { amount <= ctx.limit } }` 声明可覆盖的免审策略。宿主可省略 `fast`，也可以完全替换它。不可绕过的金额限制由独立谓词检查。

[库存预留](examples/models/features/stock-reservation.sc)用 `onDone -> match event.output` 直接处理查询结果。模式命中后还可以用 `if` 筛选，如只接受不超过可用库存的数量。见[调用结果与分支条件](docs/DSL-SYNTAX.md#调用结果与分支条件)。

[支付路由](examples/models/features/payment-routing.sc)用 `choice` 判断是否需要审核。免审或审核通过后，零元订单直接完成，其他订单等扣款和归档都结束才通知宿主。见[纯路由与容器完成](docs/DSL-SYNTAX.md#纯路由与容器完成)。

[订单校验](examples/models/features/order-check.sc)用 `Option.None` 表示查无折扣，订单仍可通过。超限则返回 `Result.Err(PaymentDeclined("limit"))`，由路由分支取出拒付原因。见[查询结果与名义错误](docs/DSL-SYNTAX.md#查询结果与名义错误)。

[示例索引](examples/README.md)按功能列出了全部模型、运行方式和 Playground 入口。

## 工作区与导入路径

根工作区 `@stateclause/workspace` 使用 pnpm 管理以下包。只有 [`@stateclause/compiler`](packages/statechart-compiler/README.md) 面向 npm 发布，其他工作区均为私有包。仓内依赖从包的公开入口导入。手写清单使用 `workspace:*`，生成包的宿主服务版本通过[定向覆盖](docs/EMIT-PKG.md#工作区-effect-结账)链接到本地。

| 包                                   | 目录                                                    | 用途                                                                                                                      |
| ------------------------------------ | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `@stateclause/compiler`              | [编译器](packages/statechart-compiler)                  | Langium 语言服务、静态校验、XState 和 Mermaid 生成器。浏览器从 `@stateclause/compiler/browser` 导入规则求值与热更新 API。 |
| `@stateclause/reasoner`              | [推理内核](packages/reasoner)                           | 独立的 TypeScript 符号推理库，支持多跳查询、证明树和证据追踪。                                                            |
| `@stateclause/npm-example`           | [结账示例包](examples/packages/npm-example)             | 从[结账模块](examples/models/checkout)生成，供 Web 绑定主备支付通道。                                                     |
| `@stateclause/effect-services`       | [服务](examples/packages/effect-services)               | 提供支付通道和审计的 Effect 服务标识。                                                                                    |
| `@stateclause/effect-example`        | [生成包](examples/packages/effect-example)              | 从[模型](examples/models/effect-checkout)生成根入口、规则与 Effect 入口。                                                 |
| `@stateclause/effect-consumer`       | [消费者](examples/packages/effect-consumer)             | 为 Node 和 Playground 提供同一套支付绑定。                                                                                |
| `@stateclause/patrol-bot`            | [双点巡检](examples/packages/patrol-bot)                | 逐步对照生成的 Pure / Effect Actor、动态 XState 机器及规则轨迹。                                                          |
| `@stateclause/werewolf-configurable` | [配置版狼人杀](examples/packages/werewolf-configurable) | TypeScript 组织座位和计票，状态机编排阶段与裁决。                                                                         |
| `@stateclause/werewolf`              | [七人狼人杀](examples/packages/werewolf)                | 用五台机器裁决一局，对照双入口事件流，按序号回放公屏、玩家和法官视图。                                                    |
| `stateclause`                        | [VS Code 扩展](apps/vscode)                             | 为桌面编辑器打包客户端、语言服务器与语法高亮。                                                                            |
| `@stateclause/web`                   | [Playground](apps/web)                                  | 交互运行九个示例，查看规则命中轨迹，编辑并回滚规则。                                                                      |
| `@stateclause/server`                | [示例服务](apps/server)                                 | 提供静态页面、健康检查和问候 API。                                                                                        |
| `@stateclause/contract`              | [HTTP 契约](packages/contract)                          | 共享 API 路径、类型与响应解码。                                                                                           |
| `@stateclause/shared`                | [共享工具](packages/shared)                             | 提供跨环境的纯函数。                                                                                                      |

编译器和推理库可以单独使用。Playground 展示 `toReasonerFacts` 生成的事实种子，宿主决定如何转换和写入推理库。详见[术语](docs/GLOSSARY.md)和[从输入到查询](docs/SEMANTICS.md)。

包名更新后，重新安装依赖并构建。已有脚本继续使用 `.sc`、`statechart-cli`、`statechart-lsp` 和 `statechart-mcp`。Langium 的语言标识仍为 `statechart`。

## 本地开发

在仓库根目录使用 Node.js `>=26.15 <27`（[.node-version](.node-version) 固定为 `26.15.0`）和 `pnpm@12.29.0`。首次使用先按锁文件安装依赖并构建工作区。

```bash
pnpm install --frozen-lockfile
pnpm run build
```

**在其他项目使用生成包**　仓库开发和构建使用 Node 26。`generate` 输出 TypeScript 源码。[`emit-pkg`](docs/EMIT-PKG.md#示例) 生成的独立包构建后输出面向 ES2023 的 ESM。宿主需要支持该格式并安装 `xstate@6.0.0-beta.14`。在 Node.js `22.22.0` 下从 JavaScript 导入打包后的订单模型，两条分支均已跑通。该结果仅覆盖此示例，最低 Node 版本尚未确定。

运行 `pnpm run dev` 后打开 <http://127.0.0.1:5173>。本地编辑和求值无需模型密钥。调用外部模型时才需要配置相应提供方。

| 命令                                                             | 用途                                                                    |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `pnpm run build`                                                 | 构建四个库、三个应用及示例，刷新 Web 的七个单机模型。                   |
| `pnpm run example:gate`                                          | 回放 [Agent 工具门控](examples/README.md#回放-agent-工具门控)。         |
| `pnpm run example:patrol`                                        | 回放 [PatrolBot](examples/README.md#回放-patrolbot-双点巡检) 巡检轨迹。 |
| `pnpm run example:werewolf-configurable`                         | 回放[配置版狼人杀](examples/packages/werewolf-configurable)。           |
| `pnpm run example:werewolf`                                      | 回放[七人狼人杀](examples/packages/werewolf)的两天对局。                |
| `pnpm exec vp run build:full`                                    | 跳过任务缓存重新构建。                                                  |
| `pnpm exec vp run compile:statecharts`                           | 从基础示例、雾港回声和支付查询生成 TS 与状态图。                        |
| `pnpm exec vp run '@stateclause/web#build:checkout'`             | 刷新并构建主备支付的工作区包。                                          |
| `pnpm run test`                                                  | 构建后运行工作区测试。                                                  |
| `pnpm run verify`                                                | 执行构建、静态检查、测试、隔离制品验证和生产冒烟测试。                  |
| `pnpm run lsp` / `pnpm run mcp`                                  | 构建后通过标准输入输出启动对应的语言服务或 MCP 服务。                   |
| `pnpm exec vp run fuzz:openai` / `pnpm exec vp run fuzz:minimax` | 使用指定模型进行脚本生成与诊断修复实验，会调用外部服务。                |

## 运行动态 XState 机器

在 Node.js 从 `@stateclause/compiler` 导入 `loadLiveMachine` 或 `createLiveMachineStore`，浏览器使用 `@stateclause/compiler/browser`。两者都可将 `.sc` 文本直接绑定到 XState v6，支持宿主动作、守卫、异步调用和延时。`simulateStatechartSource` 和 `testStatechartSource` 可在进程内回放事件，断言状态、调用顺序和规则结果。见[动态机器接入指南](docs/LIVE-MACHINE.md)。

运行 `pnpm run dev` 后打开 [EmotionIntake](http://127.0.0.1:5173/#emotion)，把 `isIntense` 的阈值从 70 改成 90。点击「校验并热替换」，观察同一刺激如何从 `defensive` 转为 `calm`。继续尝试[只改状态迁移、提交错误版本与回滚](examples/README.md#热替换情绪状态机)。

## 试玩雾港回声

Playground 默认展示交通灯。在「更多示例」中选择「雾港回声」，或直接打开[雾港回声](http://127.0.0.1:5173/#harbor)。先试着登塔。塔门锁着，你仍在码头。连续调查两次，线索只记一条。点「查看运行轨迹」，对照 [DSL 源码](examples/models/fog-harbor/fog-harbor.sc)和规则命中明细查看原因。切到「状态图」并点「查看原图」可以定位高亮的当前状态。切换示例会保留这局调查，重置游戏或刷新页面会清空进度。

<details>
<summary>展开调频步骤与三种结局（含剧透）</summary>

1. 在电报站输入 `1742`。缺少修船簿时，即使猜对也会得到 `MissingClue`。去船坞调查，再回电报站输入 `4217`，此时只有杂音（`StaticNoise`），进度仍为 2。
2. 改用 `1742`，收到电文后进度为 3，塔门开启。登塔查阅海图，进度为 4。重开时，码头和船坞的调查顺序可以互换。
3. 每局只能发一次有效信号。直接选东航道会搁浅（`Grounded`），直接选西航道可平安靠岸（`Safe`）。想救回守塔人，收报后再去船坞调查一次，拿到第五条线索，再回灯塔选西航道（`Reunion`）。

</details>

Web 用生成的机器创建 XState Actor。机器处理事件时用 `assign` 保存每条 `Option<string>` 线索。`progress` 用 [`strategy count`](docs/DSL-SYNTAX.md#计数策略-count) 统计匹配 `Some` 的线索数，开门和发信号分别检验电文、海图。`objective` 根据已收集的证据更新目标和提示，三个终态直接输出含标题和正文的 `JournalEntry.Ending`。`decode` 核实两条线索后直接比较输入的频率字符串。`+` 仅用于[数值运算](docs/DSL-SYNTAX.md#数值表达式)，不能拼接字符串。玩家根据吃水与海图选航道，模型判定结局。

## 试用支付查询

打开[支付查询](http://127.0.0.1:5173/#payment)，选择模拟响应并查询订单。对比查获、查无和业务拒绝，三者都完成调用，只有查获会登记凭据。再选「首次调用异常，随后恢复」，在 `Waiting` 时取消，或等 1.5 秒观察自动重试。持续异常会在第二次失败后结束，无响应则超时。

[Web 宿主](apps/web/src/payment-check.ts)模拟查询、登记凭据并提供延迟值。[支付模型](examples/models/features/payment-check.sc)在调用完成时把回复写入 `ctx.result`，由 `Routing` 的初始路由 `Classify` 按结果分流。只有查获时才会到达子终态 `Saved`，触发容器的 `onDone` 登记凭据。详见[调用与重试](docs/DSL-SYNTAX.md#操作契约与命名延迟)。

## 试用 Effect 支付

升级旧模型时，将 Actor 和规则集的 `failure E` 子句改为 `fails E`，保留 `requires`。Effect Actor 省略 `fails` 时失败类型默认为 `never`。若原实现需要任意业务失败，请显式写 `fails unknown`。

运行 `pnpm run example:effect` 查看 Node 演示，或启动 Playground 后打开[支付与取消](http://127.0.0.1:5173/#effect)。发起支付后切换备用通道，观察主通道的中断日志，再完成备用扣款。也可以勾选恢复选项后拒绝主通道扣款，对照 `Effect.catchTag` 与 `onError` 的处理结果。两端共享同一套[生成包绑定](examples/packages/effect-consumer/src/bindings.ts)，详见[工作区 Effect 结账](docs/EMIT-PKG.md#工作区-effect-结账)。

## 试用主备支付

打开 Playground 的 **主备支付**。页面展示 [Checkout](examples/models/checkout/checkout.sc) 和 [PaymentFlow](examples/models/checkout/payment.sc) 的只读源码。扣款由浏览器模拟。

1. 默认订单 `demo-01` 金额为 150。金额大于 100 时进入 `Review`，页面显示传给该状态的金额。点「通过 APPROVE」进入主通道。
2. 在扣款完成前点「切换备用 SWITCH」，日志会显示主通道已取消。点「完成模拟扣款」，在 `Settled` 查看通道 `backup` 和凭据 `receipt-backup-demo-01`。点「完成订单 CLOSE」，终态输出同一凭据。
3. 把订单号改为 `demo-02`、金额改为 100，点「开始新订单」。这次直接进入主通道，点「完成模拟扣款」可看到 `receipt-primary-demo-02`。
4. 点「Reset」恢复默认订单，再点「拒绝 DECLINE」，终态输出 `null`。重置和开始新订单都会停止上一流程。

修改结账模型后，按[工作区示例包指南](docs/EMIT-PKG.md#工作区结账示例)刷新。

## 从仓库根目录运行 CLI

完成上面的构建后，可直接复制以下 Bash 命令，无需全局安装 `statechart-cli`。

```bash
node packages/statechart-compiler/dist/cli/main.mjs check examples/models/basics/traffic-light.sc
node packages/statechart-compiler/dist/cli/main.mjs generate examples/models/basics/traffic-light.sc -d dist/example --mermaid --impl
node packages/statechart-compiler/dist/cli/main.mjs generate examples/models/features/payment-receipt.sc -d dist/example --mermaid
node packages/statechart-compiler/dist/cli/main.mjs validate examples/models/basics/emotion-intake.sc --json
node packages/statechart-compiler/dist/cli/main.mjs outline examples/models/basics/checkout-parallel.sc --json
node packages/statechart-compiler/dist/cli/main.mjs eval examples/models/basics/emotion-intake.sc -r arousalDelta -i '{"context":{"trust":35,"fatigue":40},"event":{"type":"STIMULUS","kind":"insult","intensity":80}}' --json
node packages/statechart-compiler/dist/cli/main.mjs coverage examples/models/basics examples/models/fog-harbor examples/models/features examples/models/features/child --json
```

- 按 [ADR 0005](docs/adr/0005-module-binding.md)，同目录 `.sc` 共享顶层类型，宿主逐台机器绑定实现。用 [`emit-pkg <dir> -d <outDir>`](docs/EMIT-PKG.md#按别名绑定子机) 生成独立包，按 `children.primary` 和 `children.backup` 为[同一子机](examples/models/features/child/child-checkout.sc)绑定不同实现。加上 [`--effect`](docs/EMIT-PKG.md#effect-与服务绑定) 可同时生成 `./rules` 和 `./effect` 入口。
- `check <file>` 解析并静态校验，不生成文件。`generate <file> -d <outDir> --mermaid --impl` 输出 XState TypeScript、Mermaid 图和实现骨架，已有的 `.impl.ts` 会保留。单文件或目录 `generate` 只要选中了调用子机的父机，就会在写入前整体报错并提示改用 `emit-pkg`。仍可单独生成没有子机调用的文件。
- 给原来的 `generate` 或 `emit-pkg` 命令加上 [`--check`](docs/EMIT-PKG.md#只读检查生成物)，可在 CI 只读核对生成物。一致时退出 0，漂移时逐项列出路径并退出 2，生成或读取失败时退出 1。
- 支付示例的 Mermaid 转移标签列出 `assign` 写入的字段，终态连到结束节点的边标注 `output`。同一转移的动作读取旧上下文，目标态的 `entry` 和终态输出读取更新后的值。见[赋值时序](docs/DSL-SYNTAX.md#机器输入上下文赋值与终态输出)。
- `validate` 返回诊断，`outline` 列出顶层状态及类型。`outline --json` 还提供[事件载荷与逐槽位绑定契约](docs/EMIT-PKG.md#读取绑定契约)。每台机器的 [`structure` 报告](CONTRIBUTING.md#读取结构投影)说明能否交给 XState 的纯数据 CLI 验证，并列出需要的宿主实现。普通叶状态为 `atomic`，含子状态的普通状态为 `compound`，路由、并行态和终态分别为 `choice`、`parallel` 和 `final`。
- `eval -i` 接受 JSON 或 `@input.json`。脚本里的 `ctx.trust` 对应输入的 `context.trust`。按需传入 `context` 和 `event`，单表 `-r` 用 `arg` 传业务值，省略 `-r` 时用 `args` 按表名传值。混用、错位或未知顶层键会报错。动态除零或数值溢出时，`eval --json` 返回 `ok: false` 和 `error`，以非零状态退出。见[数值求值错误](docs/SEMANTICS.md#有限数与求值错误)。
- `coverage` 分别统计规则条件与宿主守卫中的取反。`!` 对应 `RuleUnaryBang` 或 `GuardUnaryBang`，`not` 对应 `RuleUnaryNot` 或 `GuardUnaryNot`。

## 迁移到 XState v6

按 [ADR 0015](docs/adr/0015-single-target.md)，`generate`、`emit-pkg`、编译器生成 API 和 Web 只生成 XState v6，工作区锁定 `xstate@6.0.0-beta.14`。`generate` 默认使用 v6，也可显式传入 `--target v6`。TypeScript 可写 `generateFromModel(model, { destination, target: "v6" })`。其他目标在写文件前报错。

宿主将 `trafficLightMachine.provide(...)` 改为 `implementTrafficLight(...)`，把 `(_, { note }) => ...` 改为位置参数 `(note) => ...`。工厂返回机器逻辑，由宿主创建 Actor。没有槽位时传 `{}`。更多[绑定和上下文默认值](docs/EMIT-PKG.md)也适用于单文件生成。

<details>
<summary>展开迁移示例和兼容性说明</summary>

完成构建后，以下 Bash 示例在工作区外安装运行依赖，预期打印 `red -> green`。

```bash
stage=$(mktemp -d)
cli=packages/statechart-compiler/dist/cli/main.mjs
model=examples/models/basics/traffic-light.sc
node "$cli" generate "$model" -d "$stage/current" --impl
(
  cd "$stage/current" || exit 1
  echo '{"private":true,"type":"module"}' > package.json
  pnpm add --save-exact xstate@6.0.0-beta.14
  node --input-type=module <<'JS'
import { createActor } from "xstate"
import { implementTrafficLight } from "./traffic-light.machine.ts"
const logic = implementTrafficLight({ actions: { logTransition: (note) => console.log(note) } })
const actor = createActor(logic).start()
actor.send({ type: "NEXT" })
actor.stop()
JS
)
```

顶层与机内声明都不能覆盖[内建类型](docs/adr/0008-reserved-names.md)。旧模型需将自定义的 `data Result` 改名为 `data PaymentResult` 等，并同步更新引用。原有的 `ctx.input` 和 `event.output` 等字段访问仍可使用。

重新生成会覆盖同名 `.machine.ts`。`--impl` 保留已有的 `.impl.ts`，请在新目录生成骨架并对照检查签名。需要恢复旧绑定时，整体回退编译器、运行依赖和生成物。

</details>

## 面向 AI Agent 的确定性工具链

**只用 Skill 和本地 CLI**　在外部项目安装 [`@stateclause/compiler`](packages/statechart-compiler/README.md) 后，即可从项目根目录安装配套的语言 Skill。

```sh
pnpm exec stateclause install-skill
```

命令将包内的 [StateClause Skill](skills/stateclause/SKILL.md)、参考页和示例复制到当前目录的 `.agents/skills/stateclause/`，并打印一段可以直接交给 Agent 的提示。这一步无需联网或 MCP，不改写 `AGENTS.md`。安装编译器本身需要网络或已缓存的依赖，即使使用本地 `.tgz` 也一样。重复安装会复用相同内容。若目标已有不同内容，请先移走旧目录，安装后再对照合并。使用其他目录的客户端也可手动复制整份 Skill。

可用 `pnpm exec statechart-cli check .agents/skills/stateclause/examples/triage.sc` 试用，再按入口中的示例求值。分数 80 且重复上报时，两条规则分别贡献 10 和 2。需要本地 CLI 安装包时见[独立语言 Skill](CONTRIBUTING.md#独立语言-skill)。

- **MCP Server（stdio）** 在项目里运行 `pnpm exec statechart-mcp`，也可从本仓构建后运行 `node packages/statechart-compiler/dist/mcp/main.mjs`。除 `validate_sc`、`outline_sc`、`eval_sc_ruleset`、`compile_mermaid` 和 `get_sc_syntax_guide` 外，还可以用 [`simulate_sc` 和 `test_sc`](docs/MCP.md) 离线回放事件、推进虚拟时间并定位首个轨迹差异。
- **Descriptor / System Prompt / Eval 套件**：语言描述位于 [statechart.descriptor.yml](packages/statechart-compiler/statechart.descriptor.yml)，对齐 System Prompt 位于 [statechart-system-prompt.md](packages/statechart-compiler/prompts/statechart-system-prompt.md)；运行 `pnpm exec vpx packages/statechart-compiler/evals/run-evals.ts`（默认 `--mode=reference` 离线基线；设置 `OPENAI_API_KEY` 后可加 `--mode=llm` 评测模型一次通过率）。

CLI `validate`、浏览器 `validateStatechartSource` 和 MCP `validate_sc` 都可以校验纯类型或服务文件。没有机器时 `machineName` 为 `null`，空白或仅含注释的文本也可以通过静态校验。求值与 Mermaid 绘图仍需要机器。浏览器与 MCP 只读取传入的文本，请一并提供依赖的声明。校验同目录模块可直接把目录交给 CLI。

想知道哪些 XState 能力能直接写进 `.sc`，请查阅 [XState v6 能力对照表](docs/XSTATE-COVERAGE.md)。需要 Effect 时，请从 [双目标包及服务绑定](docs/EMIT-PKG.md#effect-与服务绑定)开始。后续计划见[路线图](docs/ROADMAP.md)。

`.sc` 语法速查与完整示例见 [docs/DSL-SYNTAX.md](docs/DSL-SYNTAX.md)；更多协作与构建约定见 [AGENTS.md](AGENTS.md)、[CONTRIBUTING.md](CONTRIBUTING.md) 与 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。
