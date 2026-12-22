# 显式生成 XState v6 独立包

`statechart-cli emit-pkg` 只编译指定目录直接包含的全部 `.sc` 文件。它与默认的 `generate` 和 Web 共用 v6 生成器。`emit-pkg`校验整个目录，从[最小语义 IR](../packages/statechart-compiler/src/ir/model.ts) 生成 TypeScript，按 [ADR 0005](adr/0005-module-binding.md) 分别绑定每台机器。

## 示例

在仓库根使用 Node 26 和 pnpm 12，先安装依赖并运行 `pnpm run build:packages`。以下 Bash 示例将交通灯、[支付凭据](../packages/statechart-compiler/examples/payment-receipt.sc)和[支付状态](../packages/statechart-compiler/examples/payment-status.sc)放入同一临时模块。

```bash
stage=$(mktemp -d)
mkdir "$stage/model"
cp apps/web/statecharts/traffic-light.sc packages/statechart-compiler/examples/payment-{receipt,status}.sc "$stage/model/"
node packages/statechart-compiler/dist/cli/main.mjs emit-pkg "$stage/model" \
  -d "$stage/lights" --name @example/lights
(
  cd "$stage/lights"
  pnpm install
  pnpm run build
  pnpm pack --out "$stage/lights.tgz"
)
```

`-d` 必填，包名默认 `@stateclause/generated`。构建先执行严格 NodeNext 检查，再由 Vite+ pack 生成 JS、声明和清单出口。宿主安装 tarball 和精确的 peer 版本 `xstate@6.0.0-beta.14`。若 pnpm 对预发布版本启用最短发布时间限制，可在对应工作区的 `pnpm-workspace.yaml` 中把 `xstate@6.0.0-beta.14` 加入 `minimumReleaseAgeExclude`。生成器不会创建或修改工作区配置。

```ts
import { createActor } from "xstate"
import { implementTrafficLight } from "@example/lights"

const logic = implementTrafficLight({
  actions: { logTransition: (note) => console.log(note) },
})
const light = createActor(logic).start()
light.send({ type: "NEXT" })
light.stop()
```

公开入口导出每台机器的 `implement<Name>` 工厂、共享类型与构造器，以及有事实或规则的机器对应的 `rules<Name>`。按声明顺序传递动作与守卫的位置参数。机器声明上下文字段时，最后追加一个包含只读 `context` 和 `event` 的对象，便于无参守卫读取上下文。动作返回 void，守卫同步返回 boolean。没有槽位时传入空对象。

宿主实现应保存在生成目录以外。重复生成会检查 `.stateclause.json` 中记录的文件摘要，保留 pack 管理的 exports。输出路径包含符号链接、同名文件不归生成器所有或生成内容被修改时，命令会报错。首次生成请使用空的构建目录。构建只保留两个专用输出路径 `dist/index.mjs` 和 `dist/index.d.mts`，请勿将宿主代码放在这两个位置。构建不清空整个 dist。更新后重新构建再消费。

## 创建带输入的 Actor 并读取结果

下例用模拟扣款实现绑定同一包的支付机器。创建时必须提供字符串 `orderId`。成功时审计动作收到 `"receipt-A1"`，终态也返回这个值。把订单号改成 `"declined"` 可验证失败路径，机器清空凭据并返回 `null`。

```ts
import { createActor, type OutputFrom } from "xstate"
import { implementPaymentReceipt } from "@example/lights"

const payment = implementPaymentReceipt({
  actions: { audit: (receipt) => console.log("audit", receipt) },
  actors: {
    async charge(id) {
      if (id === "declined") throw new Error("declined")
      return "receipt-" + id
    },
  },
})
type Result = OutputFrom<typeof payment> // string | null
const actor = createActor(payment, { input: { orderId: "A1" } })
actor.subscribe((snapshot) => {
  if (snapshot.status === "done") {
    const result: Result = snapshot.output
    console.log("result", result)
  }
})
actor.start()
```

`input.orderId` 只在上下文初始化时可读。转移上的 `assign` 一次性合并所有写入，赋值右侧、转移动作实参和动作末尾的 `scope.context` 都读取旧快照。支付成功时用 `audit(event.output)` 直接传入凭据。目标态的 `entry` 和终态输出读取新快照。详见[语法手册](dsl-syntax.md#机器输入上下文赋值与终态输出)。

## 按状态读取快照

`PaymentStatus` 从 `Pending("USD")` 开始。用 `getInputs()` 按完整状态 ID 读取当前激活的参数。重试后取得的新快照不再包含失败原因。进入 `Settled` 前，`assign` 写入凭据。在同一个快照上用 `matches` 判断状态，TypeScript 就能依据 `where` 将凭据从 `string | null` 窄化为 `string`。

```ts
import { createActor } from "xstate"
import { implementPaymentStatus } from "@example/lights"

const status = implementPaymentStatus({
  actions: {
    requestPayment: (currency) => console.log("pay", currency),
    showFailure: (reason) => console.log("failed", reason),
    showReceipt: (receipt) => console.log("paid", receipt),
  },
})
const actor = createActor(status).start()
actor.send({ type: "FAIL", reason: "declined" })
console.log(actor.getSnapshot().getInputs()["PaymentStatus.Failed"]?.reason) // declined
actor.send({ type: "RETRY", currency: "EUR" })
console.log(actor.getSnapshot().getInputs()["PaymentStatus.Failed"]) // undefined
actor.send({ type: "SETTLE", receipt: "R1" })
const snapshot = actor.getSnapshot()
if (snapshot.matches("Settled")) {
  const receipt: string = snapshot.context.receipt
  console.log(receipt) // R1
}
actor.stop()
```

## 支持范围与验收

支持顶层 `type` 别名、普通状态、终态、嵌套状态、并行区域、entry、exit、事件和定时转移。相同触发器按源码顺序尝试，守卫通过后才将动作入队。全部拒绝时事件可继续冒泡。参数支持字面量、事件与上下文字段。每个 Actor 独立初始化上下文，支持机器输入、字面量和构造器作为初值。省略默认值时，直接声明的 `string`、`number`、`boolean` 分别初始化为空字符串、0、false。允许 `undefined` 的类型及其别名（如 `type Maybe = string | undefined`）初始化为 `undefined`。其他类型须显式给出默认值，例如 `newtype OrderId = string` 对应 `context { id: OrderId = OrderId("pending") }`。缺失时生成失败，不会自动切换目标。

支持共享与机内声明的 `type`、`data`、`newtype`，以及 `first`、`collect`、`sum`、`max` 四种规则策略。[支付路由](dsl-syntax.md#纯路由与容器完成)的 `choice` 可用模式绑定传参和赋值，不能执行动作。事件 `match` 对每次决策求值一次，按声明顺序匹配并将绑定值传给动作。以 `RiskOrderFlow` 为例，`rulesRiskOrderFlow.evalRule_evaluateOrderWithTrace({ context, event })` 返回结果、派生事实与命中分支，`evalRule_evaluateOrder` 只返回结果。上下文可从 Actor 的 `getSnapshot().context` 取得。

`invoke` 通过工厂参数中的 `actors` 绑定。实现接收声明的位置参数，最后一个参数是 `AbortSignal`，返回 Promise。退出调用状态时应监听取消信号，释放外部资源。完成值可通过 `event.output` 传递，拒绝值 `event.error` 为 `unknown`，宿主需先检查类型。普通自转移不会重新进入状态。例如 `OrderFlow` 选中 `canRetry` 分支时只执行转移动作，仍停留在 `charging`，不会再次发起扣款。

根目录 `pnpm run verify` 默认执行生成源码消费与调用测试，无需单独安装实验依赖。构建后可定向执行：

```bash
pnpm exec vp test run packages/statechart-compiler/tests/{emit-pkg,invoke,assignment-actor,machine-values,state-input-actor,state-input-validation,guides}.test.ts
node scripts/smoke-emit-pkg.mjs
```

第二条命令独立于工作区验收，需要 pnpm 缓存或网络。它检查重复生成与宿主文件保护，在临时目录构建、打包并安装 tarball，再用相同的类型正负例和真实 Actor 轨迹验证安装包及默认 `generate` 输出。对照用的 v5 机器位于单独目录，只覆盖旧语法。函数式机器导出 JSON 后的限制与纯数据对照见[四层验证](../CONTRIBUTING.md#xstate-v6-四层验证)。
