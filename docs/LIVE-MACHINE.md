# 在 Node.js 和浏览器运行动态 XState v6 机器

运行时拿到完整的 `.sc` 文本时，可以直接绑定宿主并启动 Actor。安装 `@stateclause/compiler` 和 `xstate@6.0.0-beta.14`。浏览器使用 `@stateclause/compiler/browser`，Node.js 也可以从 `@stateclause/compiler` 导入相同的函数和类型。

| 目的                       | 入口                                                                                                | 返回值                                                          |
| -------------------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| 解析、校验并绑定一台机器   | `loadLiveMachine(source, bindings?)`                                                                | `Promise<LoadLiveMachineResult>`                                |
| 保存有限个已通过校验的版本 | `createLiveMachineStore(options?)`                                                                  | `LiveMachineStore`                                              |
| 在虚拟时钟上离线回放       | `simulateStatechartSource(source, options?)`                                                        | `Promise<SimulationSourceReport>`                               |
| 断言启动和每步的观察值     | `testStatechartSource(source, options)`                                                             | `Promise<SimulationSourceReport>`                               |
| 只看文档诊断或声明结构     | `validateStatechartSource(source, { contract }?)`、`outlineStatechartSource(source, { contract }?)` | `Promise<ValidateSourceReport>`、`Promise<OutlineSourceReport>` |

只求值规则时，仍从 `@stateclause/compiler/browser` 导入 `loadLiveRules` 和 `createLiveRuleStore`。两个动态机器入口都能通过 `loaded.rules` 访问同一台机器的规则。动态机器通过 Langium 校验、Machine IR 和 XState 的 `setup().createMachine()` 构建，执行路径不生成或求值 JavaScript 文本。宿主控制可执行的回调，加载外部策略时请给它最少的权限。

## 从源码启动

下面几个代码块可以按顺序放入同一个 TypeScript 模块。

```ts
import { createActor } from "xstate"
import {
  createLiveMachineStore,
  loadLiveMachine,
  simulateStatechartSource,
  testStatechartSource,
  validateStatechartSource,
  type HostContract,
} from "@stateclause/compiler/browser"

const source = `machine Gate {
  input { limit: number }
  context { limit: number = input.limit }
  events { SUBMIT(amount: number) }
  guards { online }
  actions { remember(amount: number) }
  ruleset allowed(event: SUBMIT) -> boolean {
    event.amount <= ctx.limit => true
    _ => false
  }
  initial Ready
  state Ready {
    on SUBMIT [guard online and ruleset allowed(event)] -> Accepted / remember(event.amount)
    on SUBMIT -> Review
  }
  final Accepted
  final Review
}`

const contract: HostContract = {
  machineName: "Gate",
  input: { limit: "number" },
  events: { SUBMIT: { amount: "number" } },
  rulesets: {
    allowed: { returnType: "boolean", eventDomain: ["SUBMIT"], hasWildcard: true },
  },
  exact: true,
}
const input = { limit: 5 }
const event = { type: "SUBMIT", amount: 5 }
const bindings = {
  contract,
  input,
  guards: { online: () => true },
  actions: { remember: (amount: number) => console.log("remember", amount) },
}

const loaded = await loadLiveMachine(source, bindings)
if (!loaded.ok) throw new Error(JSON.stringify(loaded.errors))

const actor = createActor(loaded.machine).start()
loaded.bundle.validateEvent(event)
actor.send(event) // remember 5
console.log(actor.getSnapshot().value) // Accepted
actor.stop()
```

加载成功后，`loaded.machine` 是可直接交给 `createActor` 或 `createEffectActor` 的 XState 机器。`loaded.rules` 独立提供 `evaluateRuleset`、`evaluateAll` 等求值方法。`loaded.bundle` 包含这两个句柄和 `machineName`、`contracts`、`source`、`mermaid`、`warnings`、`version`。加载失败时读取 `errors`、`warnings`、`diagnostics`。诊断行列从 1 开始，结束位置不包含在范围内。

### 绑定和校验时机

- `actions` 和 `guards` 按声明顺序接收位置参数。机器声明了上下文字段时，末尾再传 `{ context, event }`。守卫应是返回布尔值的纯函数。有默认体的守卫允许省略或覆盖。`delays` 按名称绑定 `({ context, event }) => 毫秒数`。
- `actors` 绑定 `(...args, signal: AbortSignal) => Promise<结果>`。返回和拒绝分别进入 `onDone` 和 `onError`，离开调用状态时 XState 会取消调用。传给 `createEffectActor` 时仍使用上述 Promise 签名。需要生成带 Effect 服务类型的实现或编排子机器时用 [emit-pkg](EMIT-PKG.md)。
- 加载时会核对绑定名、必填项和函数类型。加载本身不启动 Actor。传入 `bindings.input` 可在安装前校验默认启动参数。`createActor(machine, { input })` 能为每个实例覆盖完整输入。省略默认值时，必填字段可以留到创建 Actor 时提供。
- `bundle.validateInput(value)`、`bundle.validateEvent(value)` 校验失败时抛出带 `code` 的异常。启动输入错误会使 Actor 进入错误状态。无效公开事件被 XState 退回为死信，状态保持原值。内部事件由 `raise` 触发。运行时异常通过 Actor 的 `error` 订阅处理。
- 动态文本的类型要到运行时才能确定。`maxSteps` 默认为 10000，限制一次表达式求值的工作量和 XState 内部迭代次数。长期运行的 Actor 在后续事件中有新的预算。含多台机器的文档用 `bindings.machine` 指名选取，选中的机器需要初态。

## 在安装前检查应用契约

```ts
const draft = "// 等待生成策略"
console.log((await validateStatechartSource(draft)).ok) // true
const admission = await validateStatechartSource(draft, { contract })
console.log(admission.diagnostics[0]?.code) // host-machine-count
```

`contract` 是可选的。传入后，文档必须自包含，且恰有一台机器。可以要求机器名、启动字段、公开事件和特定规则表。每个列出的事件都要匹配完整载荷字段，空载荷写 `{}`。类型按 `outlineStatechartSource` 给出的声明签名匹配，保留具名类型的名称。`exact: true` 还会拒绝指定组中额外的事件或规则表。

每个规则表都指定 `returnType`，可进一步约束 `strategy`、`hasWildcard`、`parameterType`、`eventDomain` 和 `optionalEvent`。`eventDomain: null` 表示无事件，`parameterType: null` 表示无业务参数。指定事件集合时忽略顺序，`Option<…>` 事件域要加 `optionalEvent: true`。`hasWildcard: true` 要求末尾有唯一的 `_` 兜底臂。契约失败返回 `host-machine-count`、`host-machine-name`、`host-input`、`host-event` 或 `host-ruleset` 诊断。

## 热替换与回滚

```ts
const store = createLiveMachineStore({ ...bindings, maxHistory: 5 })
const first = await store.apply(source)
if (!first.ok) throw new Error(JSON.stringify(first.errors))
let running = createActor(first.machine).start()

const update = await store.apply(source.replace("<=", "<"))
if (update.ok) {
  running.stop()
  running = createActor(update.machine).start()
}
running.send(event)
console.log(running.getSnapshot().value) // Review

const rejected = await store.apply(draft)
console.log(rejected.ok, store.getCurrent()?.version) // false 2
const previous = store.rollback()
if (previous) {
  running.stop()
  running = createActor(previous.machine).start()
  running.send(event)
  console.log(running.getSnapshot().value) // Accepted
}
running.stop()
```

`apply` 按提交顺序编译。只有成功的版本进入历史，默认最多保留 20 个旧版本。失败后旧 Actor 仍可运行。`snapshot()` 返回 `current`、`historyDepth`、`lastDiagnostics` 和已分配的最高版本号 `version`。回滚后读取 `current.version` 可知实际生效的版本。历史为空时 `rollback()` 返回当前版本，从未安装时返回 `null`。

Store 管理编译结果。宿主负责启动、停止和订阅 Actor。示例每次成功安装或回滚都从初态重启，状态、定时器和在途调用不会自动迁移。应用可以先用下面的离线场景验证候选策略，再调用 `apply`。

## 在进程内断言规则与状态

```ts
const offline = { input, guards: { online: true } }
const simulated = await simulateStatechartSource(source, {
  ...offline,
  traceRules: true,
  steps: [{ event }],
})
console.log(simulated.trace[1]?.rules) // [{ ruleset: "allowed", value: true }]

const check = await testStatechartSource(source, {
  ...offline,
  initial: { state: "Ready", calls: [] },
  steps: [
    {
      event,
      expected: {
        state: "Accepted",
        calls: ["online:true", "remember"],
        rules: [{ ruleset: "allowed", value: true }],
      },
    },
  ],
})
if (!check.ok) console.error(check.error.code, check.divergence)
```

回放函数也接受 `{ source, ...options }` 单对象请求，和 [MCP](MCP.md) 共享数据格式与虚拟时钟。离线模式只接受数据，不会调用上面的真实宿主。`expected.rules` 比较本步实际执行的规则表名和返回值，保留求值顺序和重复调用。省略该字段时只检查状态与调用，`[]` 明确断言本步没有规则求值。可单独为启动步骤 `initial` 提供相同的断言。`traceRules: true` 包含所有步骤的决策，便于先观察再写测试。

进程内期望值可直接包含 `undefined`。为保证 JSON 往返后仍可回放，`trace`、`divergence` 和 `replay` 中的规则缺值会写成 `null`，用同一条决策的 [`undefinedPaths`](MCP.md#同时断言规则结果) 标记位置。普通 `null` 没有该标记。

浏览器演练见 [EmotionIntake](../examples/README.md#热替换情绪状态机)。[Agent Action Gate](../examples/packages/agent-action-gate/run.mjs) 包含状态和动作都正确但规则结果错误的反例。[PatrolBot](../examples/packages/patrol-bot/src/replay.ts) 对照编译生成和动态绑定的 Pure / Effect Actor。
