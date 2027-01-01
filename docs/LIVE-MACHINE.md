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

下文的 TypeScript 代码块可以按顺序放入同一个模块。文末的[资源回收示例](#取消和求值异常时回收宿主资源)单独运行。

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
- 每组方法的 `this` 指向传入的组对象。例如 `actions: counter` 可直接传入有私有字段和原型方法的类实例。Live 加载时读取并绑定回调一次，后续调用能访问实例的最新状态。普通字典只接收自有可枚举的回调，不能用继承来的字典键满足声明。
- `actors` 绑定 `(...args, signal: AbortSignal) => Promise<结果>`。返回和拒绝分别进入 `onDone` 和 `onError`，离开调用状态时 XState 会取消调用。
- 加载时会核对绑定名、必填项和函数类型。加载本身不启动 Actor。传入 `bindings.input` 可在安装前校验默认启动参数。`createActor(machine, { input })` 能为每个实例覆盖完整输入。省略默认值时，必填字段可以留到创建 Actor 时提供。
- `bundle.validateInput(value)`、`bundle.validateEvent(value)` 校验失败时抛出带 `code` 的异常。启动输入错误会使 Actor 进入错误状态。无效公开事件被 XState 退回为死信，状态保持原值。内部事件由 `raise` 触发。运行时异常通过 Actor 的 `error` 订阅处理。
- 含多台机器的文档用 `bindings.machine` 指名选取，选中的机器需要初态。

### 规则求值超限后如何恢复

`maxSteps` 默认为 10,000，限制一次表达式求值的工作量和 XState 内部迭代次数。规则解释超限会抛出 `RuleStepLimitError`。从根入口或 `/browser` 导入该类，用 `error instanceof RuleStepLimitError` 判断后可读取 `error.maxSteps`。AOT 生成的规则不按解释器步数计费。

- 单独调用 `loaded.rules.evaluateRuleset(...)` 时，调用方可以捕获异常。下一次调用会重新分配预算。
- 在转移中抛出该异常时，Actor 会通知 `error` 订阅者，快照变为 `status: "error"`。该实例不再处理后续事件。修正规则或调整预算后，重新加载机器并创建新的 Actor。

### 动态运行时的边界

| 场景                                 | 当前支持                                                                               |
| ------------------------------------ | -------------------------------------------------------------------------------------- |
| `invoke` 调用宿主提供的异步逻辑      | 通过 `actors` 绑定 Promise 函数                                                        |
| `invoke` 启动另一个 `.sc` 子机       | 动态加载和离线回放返回 `unsupported-feature`。请用 [AOT 模块生成](EMIT-PKG.md)绑定子机 |
| `createEffectActor(loaded.machine)`  | 可启动动态生成的 XState 机器，宿主仍按上面的签名传入回调                               |
| 原生 `@xstate/effect` 回调及服务环境 | 动态入口不接收直接返回 Effect 的实现。请用 [AOT Effect 目标](EMIT-PKG.md)              |

## 在安装前检查应用契约

```ts
const draft = "// 等待生成策略"
console.log((await validateStatechartSource(draft)).ok) // true
const admission = await validateStatechartSource(draft, { contract })
console.log(admission.diagnostics[0]?.code) // host-machine-count
```

`contract` 是可选的。传入后，文档必须自包含，且恰有一台机器。可以要求机器名、启动字段、公开事件和特定规则表。每个列出的事件都要匹配完整载荷字段，空载荷写 `{}`。类型可按 `outlineStatechartSource` 返回的签名填写。`exact: true` 还会拒绝指定组中额外的事件或规则表。

契约按类型结构比较输入、事件字段、规则参数和返回值。联合成员可换序、去重或加括号，记录字段可换序，`Array<T>` 与 `T[]` 等价。例如 `(string | number)[]` 可匹配 `Array<number | string>`。字段是否可选、字面量内容、数组层数和泛型实参顺序仍须一致。具名类型按声明名匹配，不展开候选源码中的别名。

宿主签名的单引号和双引号字面量均支持四位 Unicode 转义。例如 `'\u000A'` 与 `"\u000a"` 都表示换行，`"\\u000A"` 保留字面的反斜杠。签名语法错误会额外返回 `host-signature`，消息包含 `events.SUBMIT.amount` 或 `rulesets.allowed.returnType` 等契约路径和解析原因。类型合法但与声明不符时只返回对应的分组诊断。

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

`apply` 按提交顺序编译。只有成功的版本进入历史，默认最多保留 20 个旧版本。失败后旧 Actor 仍可运行。`snapshot()` 返回 `current`、`historyDepth`、`lastDiagnostics` 和已分配的最高版本号 `version`。回滚后读取 `current.version` 可知实际生效的版本。

机器 Store 与规则 Store 的 `rollback()` 都是同步操作。

- 有历史时立即恢复并返回上一版。更早提交但尚未生效的 `apply` 会得到 `ok: false` 和 `apply-superseded` 诊断，不能再次覆盖当前版本、消耗版本号或更新 `lastDiagnostics`。此后提交的请求正常排队。
- 历史为空时返回 `null`，保留当前版本和待处理请求。宿主只在返回值非空时替换 Actor，避免重置运行状态和定时器。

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

离线 `maxSteps` 取 1 至 10,000 的整数，默认 10,000。输入步数与实际执行的定时回调分别累计，各自受这个上限约束。拆分 `advanceMs` 不会重置预算。已取消的回调不计数。

`simulateStatechartSource` 和 `testStatechartSource` 另有独立的 `maxMachineSteps` 和 `maxExpressionSteps`，分别限制整次回放的机器工作量和表达式求值次数。两者都默认 10,000，允许 1 至 100,000 的整数。超限时 `error.code` 为 `step-limit`，可从 `error.limit` 读取类别、用量和上限。根入口和 `/browser` 都导出 `SimulationLimit` 类型。五种类别和步号见[回放预算](MCP.md#回放预算)。

例如已确认模型会终止，且规则需要较多比较时，可复用模拟请求，只提高表达式预算并从头重放。

```ts
if (simulated.error?.limit?.kind === "expression-steps" && simulated.replay) {
  const retried = await simulateStatechartSource({
    ...simulated.replay,
    maxExpressionSteps: 20_000,
  })
  console.log(retried.ok, retried.trace.length)
}
```

进程内期望值可直接包含 `undefined`。为保证 JSON 往返后仍可回放，`trace`、`divergence` 和 `replay` 中的规则缺值会写成 `null`，用同一条决策的 [`undefinedPaths`](MCP.md#同时断言规则结果) 标记位置。普通 `null` 没有该标记。

浏览器演练见 [EmotionIntake](../examples/README.md#热替换情绪状态机)。[Agent Action Gate](../examples/packages/agent-action-gate/run.mjs) 包含状态和动作都正确但规则结果错误的反例。[PatrolBot](../examples/packages/patrol-bot/src/replay.ts) 对照编译生成和动态绑定的 Pure / Effect Actor。

## 取消和求值异常时回收宿主资源

监控 Actor 时同时看快照的 `status` 和 `value`，启动前就订阅 `error`。下载期间，`entry` 启动一个宿主计时器，`invoke` 另起一个等待任务。以下两次运行都在任务完成前发送事件。

| 触发事件                 | `value` 与 `status` | `error` 通知 | `exit` 执行 | 调用的 `signal.aborted` | 计时器释放          |
| ------------------------ | ------------------- | ------------ | ----------- | ----------------------- | ------------------- |
| 正常 `CANCEL`            | `Cancelled done`    | 0 次         | 1 次        | `true`                  | 由 `exit` 释放 1 次 |
| `CHECK` 传入 0，规则除零 | `Loading error`     | 1 次         | 0 次        | `true`                  | 由错误订阅释放 1 次 |

第二次运行仍显示 `Loading`，但该实例已经终止。此时再发 `CANCEL` 无效。规则求值异常发生在父机转移时，调用的 `onError` 只处理调用本身失败。宿主把清理写成幂等函数，供退出动作、错误订阅和最终收尾共用。每个实例单独持有资源。

在已安装 `@stateclause/compiler` 和 `xstate@6.0.0-beta.14` 的 Node.js 26 项目中保存为 `cleanup.mjs`，运行 `node cleanup.mjs`。应依次打印表中的两组状态，无须等满一分钟。

```js
import assert from "node:assert/strict"
import { setTimeout as delay } from "node:timers/promises"
import { loadLiveMachine } from "@stateclause/compiler"
import { createActor } from "xstate"

const source = `machine Download {
  events { CANCEL CHECK(parts: number) }
  actions { startTimer leave }
  actors { fetchFile: Promise<string> }
  ruleset ready(event: CHECK) -> boolean {
    100 / event.parts > 1 => true
    _ => false
  }
  initial Loading
  state Loading {
    entry startTimer
    exit leave
    invoke fetchFile { onDone -> Complete }
    on CANCEL -> Cancelled
    on CHECK [ruleset ready(event)] -> Complete
  }
  final Cancelled
  final Complete
}`

for (const fail of [false, true]) {
  let timer, signal
  let exits = 0
  let releases = 0
  const errors = []
  function release() {
    if (timer === undefined) return
    clearInterval(timer)
    timer = undefined
    releases++
  }

  const loaded = await loadLiveMachine(source, {
    actions: {
      startTimer() {
        timer = setInterval(() => {}, 1000)
      },
      leave() {
        exits++
        release()
      },
    },
    actors: {
      fetchFile(abort) {
        signal = abort
        return delay(60000, "data", { signal })
      },
    },
  })
  assert(loaded.ok, JSON.stringify(loaded.diagnostics))
  const actor = createActor(loaded.machine)
  actor.subscribe({
    error(error) {
      errors.push(error)
      release()
    },
  })
  try {
    actor.start()
    assert.equal(actor.getSnapshot().status, "active")
    assert.equal(actor.getSnapshot().value, "Loading")
    assert.ok(signal instanceof AbortSignal)
    assert.equal(signal.aborted, false)
    assert.ok(timer)
    actor.send(fail ? { type: "CHECK", parts: 0 } : { type: "CANCEL" })
    const snapshot = actor.getSnapshot()
    assert.equal(snapshot.value, fail ? "Loading" : "Cancelled")
    assert.equal(snapshot.status, fail ? "error" : "done")
    assert.equal(signal.aborted, true)
    assert.equal(releases, 1)
    assert.equal(errors.length, fail ? 1 : 0)
    if (fail) {
      assert.ok(errors[0] instanceof RangeError)
      assert.match(errors[0].message, /Division by zero/)
      assert.equal(snapshot.error, errors[0])
      actor.send({ type: "CANCEL" })
      assert.equal(actor.getSnapshot().value, "Loading")
      assert.equal(actor.getSnapshot().status, "error")
      assert.equal(errors.length, 1)
    }
    assert.equal(exits, fail ? 0 : 1)
    console.log(snapshot.value, snapshot.status)
  } finally {
    actor.stop()
    release()
  }
  assert.equal(releases, 1)
}
```

这里的 `delay` 会响应传入的 `AbortSignal`。换成网络请求时要把信号传给支持取消的 API。收到中止信号只说明发出了取消请求。忽略信号的后台工作可能继续执行，宿主仍须保留句柄并主动终止它。独立动作启动的计时器也需要宿主调用 `clearInterval`。
