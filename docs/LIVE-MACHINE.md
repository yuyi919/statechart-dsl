# 在 Node.js 和浏览器运行动态 XState v6 机器

运行时拿到完整的 `.sc` 文本时，可以直接绑定宿主并启动 Actor。安装 `@stateclause/compiler` 和 `xstate@6.0.0-beta.14`。浏览器使用 `@stateclause/compiler/browser`，Node.js 也可以从 `@stateclause/compiler` 导入相同的函数和类型。

| 目的                       | 入口                                                                                                | 返回值                                                          |
| -------------------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| 解析、校验并绑定一台机器   | `loadLiveMachine(source, bindings?)`                                                                | `Promise<LoadLiveMachineResult>`                                |
| 保存有限个已通过校验的版本 | `createLiveMachineStore(options?)`                                                                  | `LiveMachineStore`                                              |
| 在虚拟时钟上离线回放       | `simulateStatechartSource(source, options?)`                                                        | `Promise<SimulationSourceReport>`                               |
| 断言启动和每步的观察值     | `testStatechartSource(source, options)`                                                             | `Promise<SimulationSourceReport>`                               |
| 看文档诊断、声明或契约结果 | `validateStatechartSource(source, { contract }?)`、`outlineStatechartSource(source, { contract }?)` | `Promise<ValidateSourceReport>`、`Promise<OutlineSourceReport>` |

只求值规则时，仍从 `@stateclause/compiler/browser` 导入 `loadLiveRules` 和 `createLiveRuleStore`。两个动态机器入口都能通过 `loaded.rules` 访问同一台机器的规则。动态机器通过 Langium 校验、Machine IR 和 XState 的 `setup().createMachine()` 构建，执行路径不生成或求值 JavaScript 文本。宿主控制可执行的回调，加载外部策略时请给它最少的权限。

## 从源码启动

下文的 TypeScript 代码块可以按顺序放入同一个模块。文末的[资源回收示例](#取消和求值异常时回收宿主资源)单独运行。

```ts
import { createActor, initialTransition, transition } from "xstate"
import {
  createLiveMachineStore,
  loadLiveMachine,
  simulateStatechartSource,
  testStatechartSource,
  validateStatechartSource,
  type HostContract,
  type LiveRuleTrace,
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
  initial: "Ready",
  allowedCapabilities: ["context", "actions", "guards"],
  services: [],
  actions: {
    remember: { input: [{ name: "amount", type: "number" }], requirements: [] },
  },
  guards: { online: { input: [], optional: false } },
  actors: {},
  delays: {},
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

### 查看一次转移实际命中的规则

在 `loadLiveMachine` 或 `createLiveMachineStore` 的选项里传入 `onRuleTrace`。每次启动或事件处理各回调一次，包含这次计算触发的 `choice`、内部事件等后续求值。默认关闭。下面仍用上面的 Gate，先计算，再交给独立的 Actor 执行。

```ts
const observations: LiveRuleTrace[] = []
const tracked = await loadLiveMachine(source, {
  ...bindings,
  onRuleTrace: (step) => observations.push(step),
})
if (!tracked.ok) throw new Error(JSON.stringify(tracked.errors))

const [start] = initialTransition(tracked.machine)
const [planned] = transition(tracked.machine, start, event)
console.log(planned.value) // Accepted，尚未执行 remember
const runningGate = createActor(tracked.machine).start()
runningGate.send(event) // remember 5
for (const step of observations) {
  if (step.event.type !== "SUBMIT") continue
  console.log(step.outcome, step.actorRef === runningGate, step.version)
  // computed false 1，随后是 committed true 1
  for (const rule of step.rules) {
    console.log(
      rule.ruleset,
      rule.value,
      rule.matchedArms.map((arm) => arm.ruleId),
    )
    // allowed true ["allowed#0"]
  }
}
runningGate.stop()
```

`step.rules` 按执行顺序保留每次完整的 `LiveRuleEvaluation`，包括重复调用、被拒守卫中的求值和聚合表的多条命中臂。臂编号从 0 开始。把 `online` 改为返回 `false`，会短路跳过 `allowed`，本步仍转入 Review，`rules` 为空。单独调用 `loaded.rules.evaluateRuleset` 即使得到相同裁决，也无法证明当时执行过该表。和回放对照时，按顺序取出每条的 `ruleset` 与 `value`，缺值的编码见[离线断言](#在进程内断言规则与状态)。

| `outcome`   | 本步能确认的结果                                                                                                                                      |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `computed`  | XState 的 `initialTransition` 或 `transition` 算出新快照。返回值和待执行动作保持原样。                                                                |
| `committed` | Actor 在 `start()` 或处理事件后发布了新快照。自转移也可能保留原状态名。                                                                               |
| `unhandled` | XState 返回原快照。即使某个守卫执行过规则，也没有提交新的状态。                                                                                       |
| `error`     | 计算或同步动作失败。读取 `error` 和已成功完成的 `rules`。若在某表的实参、事实或规则求值中失败，`failedRuleset` 是该表名，失败的调用没有伪造的命中值。 |

前三种结果的 `snapshot` 就是本次返回或发布的快照。每条规则只说明曾经求值，拒绝第一条边后另一条边仍可能成功。纯计算的异常继续抛给调用者，Actor 的异常仍需订阅 `error`。观测不等待异步工作完成。

`machineName` 和 `version` 对应实际运行的版本。用 `actorRef === actor` 区分同一台机器的不同实例，纯计算的 `actorRef` 为 `null`。启动事件标记为 `xstate.init`。嵌套分发按各自完成时机报告。`snapshot.can`、`snapshot.check`、停止 Actor 和单独求值都不会追加记录。

回调同步调用。请把事件、快照与规则载荷当作只读引用，长期存储时只提取所需字段。回调自身抛错或返回被拒绝的 Promise 不会改变转移结果，需在回调内自行处理记录失败。

### 绑定和校验时机

- `actions` 和 `guards` 按声明顺序接收位置参数。机器声明了上下文字段时，末尾再传 `{ context, event }`。守卫应是返回布尔值的纯函数。有默认体的守卫允许省略或覆盖。`delays` 按名称绑定 `({ context, event }) => 毫秒数`。
- 每组方法的 `this` 指向传入的组对象。例如 `actions: counter` 可直接传入有私有字段和原型方法的类实例。Live 加载时读取并绑定回调一次，后续调用能访问实例的最新状态。普通字典只接收自有可枚举的回调，不能用继承来的字典键满足声明。
- `actors` 绑定 `(...args, signal: AbortSignal) => Promise<结果>`。返回和拒绝分别进入 `onDone` 和 `onError`，离开调用状态时 XState 会取消调用。
- 加载时会核对绑定名、必填项和函数类型。加载时不会启动绑定了真实宿主的 Actor。传入 `bindings.input` 可在安装前校验默认启动参数。`createActor(machine, { input })` 能为每个实例覆盖完整输入。省略默认值时，必填字段可以留到创建 Actor 时提供。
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

const extra = source.replace("actions {", "actions { erase ")
const rejectedSlot = await validateStatechartSource(extra, { contract })
console.log(rejectedSlot.diagnostics[0]?.code) // host-slot，消息包含 actions.erase
```

`contract` 是可选的纯数据。传入后，文档必须自包含，且恰有一台机器。语言检查通过后，`validateStatechartSource`、`outlineStatechartSource`、`loadLiveMachine` 和机器 Store 的 `apply` 先做同一份静态检查，再按需运行宿主指定的[离线场景](#在绑定前检查启动决策与复位)。契约违约时，outline 省略 `contracts`，Live 在读取回调绑定前返回诊断，Store 保留旧机器、历史和版本号。

### 指定组和空白名单

`machineName` 核对机器名，`initial` 核对根部显式指定的初态名。`initial: null` 要求没有根初态，可用来检查纯规则机器。启动动态机器仍需初态。指定顶层 `input` 或某个事件后，须列出全部字段，空载荷写 `{}`。

| 宿主写法                                 | 接受的声明                                                                       |
| ---------------------------------------- | -------------------------------------------------------------------------------- |
| 省略某组，即使设置 `exact: true`         | 对该组的名字和签名不加限制                                                       |
| `actions: { remember: {} }`              | 必须声明动作 `remember`，允许其他动作，未指定的签名细节不限                      |
| `actions: { remember: {} }, exact: true` | 只允许且必须声明 `remember`，不自动限制其他组                                    |
| `actions: {}, services: [], exact: true` | 禁止动作和顶层服务声明。省略 `exact` 或设为 `false` 时，空组没有必需项，允许新增 |

`exact` 对明确给出的 `events`、`rulesets`、`actions`、`guards`、`actors`、`delays` 和 `services` 生效。前六组按名称索引，`services` 列出顶层服务名。服务顺序不限，不能重复。沿用只列出事件与规则表的旧契约时，新增槽位或服务不会触发这些新检查。

### 槽位、类型与服务

每个槽位以组和名称共同标识。同名动作不能满足守卫要求。可以从可信模型的 `outlineStatechartSource` 结果中取 `machines[0].contracts.slots`，按 `kind` 和 `name` 分组填写。保留这两个字段时也会核对它们。其余字段按需指定。

- `input` 是按声明顺序排列的 `{ name, type }` 完整数组，同时核对位置、名字和类型。`[]` 要求零个声明参数。运行时补入的作用域和 `AbortSignal` 不在这里。
- `success` 是成功值类型。动作、守卫、命名延迟分别为 `void`、`boolean`、`number`。守卫的 `optional: true` 要求存在默认体，`false` 要求必须由宿主绑定。
- Actor 可分别指定原始 `returnType`、outline 推导的 `success` 与 `failure`。例如 `read: Promise<string> fails Offline` 对应 `{ returnType: "Promise<string>", success: "string", failure: "Offline" }`。省略 `fails` 时，失败类型为 `never`。若所有联合成员等价，按一个成员推导成功值。例如 `Promise<string | string>` 和 `Promise<string>` 都得到 `success: "string"`，各自的 `returnType` 保留原声明。
- 动作与 Actor 的 `requirements` 核对该槽位的完整 `requires` 集合。与 `exact` 无关，`[]` 禁止该槽位要求任何服务，省略则不限。即使某服务已在顶层声明，也可用此字段拦住槽位新增的依赖。

契约按类型结构比较输入、事件字段、规则参数、槽位参数和结果。联合成员可换序、去重或加括号，记录字段可换序，`Array<T>` 与 `T[]` 等价。例如 `(string | number)[]` 可匹配 `Array<number | string>`。字段是否可选、字面量内容、数组层数和泛型实参顺序仍须一致。具名类型按声明名匹配，不展开候选源码中的别名。

宿主签名的单引号和双引号字面量均支持四位 Unicode 转义。例如 `'\u000A'` 与 `"\u000a"` 都表示换行，`"\\u000A"` 保留字面的反斜杠。签名语法错误会额外返回 `host-signature`，消息包含 `events.SUBMIT.amount` 或 `rulesets.allowed.returnType` 等契约路径和解析原因。类型合法但与声明不符时只返回对应的分组诊断。

每个规则表都指定 `returnType`，可进一步约束 `strategy`、`hasWildcard`、`parameterType`、`eventDomain` 和 `optionalEvent`。`eventDomain: null` 表示无事件，`parameterType: null` 表示无业务参数。指定事件集合时忽略顺序，`Option<…>` 事件域要加 `optionalEvent: true`。`hasWildcard: true` 要求末尾有唯一的 `_` 兜底臂。契约失败返回 `host-machine-count`、`host-machine-name`、`host-input`、`host-event` 或 `host-ruleset` 诊断。

### 限制模型能力

`allowedCapabilities` 独立于 `exact`。省略时不限制，列出时只准使用列出的能力，允许不用。`[]` 禁止下列所有能力。上面的 Gate 允许保留上下文、动作和守卫，同时用 `exact` 限制具体的动作和守卫名。

| 能力名                                              | 检查范围                                                                                                |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `actions`、`guards`、`actors`、`delays`、`services` | 对应槽位或服务的声明，包括未调用的声明                                                                  |
| `context`、`internalEvents`、`emitted`              | 对应声明块                                                                                              |
| `entry`、`exit`、`assign`、`raise`、`emit`          | 进入与退出钩子、赋值、内部事件触发和对外通知                                                            |
| `timers`、`invoke`                                  | 所有 `after` 和 `timeout`，包括固定时长，以及异步调用。命名延迟和 Actor 还要分别允许 `delays`、`actors` |
| `choice`、`parallel`、`history`                     | 选择、平行和历史状态                                                                                    |

检查遍历嵌套状态和未走过的分支。`host-initial`、`host-slot`、`host-service` 和 `host-capability` 指出违约项。消息包含 `actors.read.input[0].type`、`actions.remember.requirements.Audit` 等路径。诊断定位到实际声明或用法，漏项定位到所属声明或同名异类槽位。

静态准入只约束源码中声明的能力和签名。宿主仍需控制回调实际访问的服务。根初态匹配也不能保证启动后停留在该状态，或某个事件没有副作用。可用以下场景在安装前拦住不符合要求的候选版本。

### 在绑定前检查启动、决策与复位

宿主要求启动和复位都回到 `Ready`，且这两步都不能产生效果。下面把 `automatic` 分别设为真和假，检查两条决策路径。动作 `write` 只允许出现在自动批准的那一步。

```ts
const decisionSource = `machine Decision {
  events { CHOOSE RESET }
  actions { write }
  guards { automatic }
  initial Ready
  state Ready {
    on CHOOSE [guard automatic] -> Approved / write
    on CHOOSE -> Manual
  }
  state Approved { on RESET -> Ready }
  state Manual { on RESET -> Ready }
}`

const ready = { allowedTargets: ["Ready"], allowedEffects: [] }
const protocol: HostContract = {
  initial: "Ready",
  scenarios: [true, false].map((automatic) => ({
    guards: { automatic },
    initial: ready,
    steps: [
      {
        event: { type: "CHOOSE" },
        allowedTargets: automatic ? ["Approved"] : ["Manual"],
        allowedEffects: automatic ? ["write"] : [],
      },
      { event: { type: "RESET" }, ...ready },
    ],
  })),
}

const candidate = decisionSource.replace("RESET -> Ready", "RESET -> Ready / write")
const accepted = await validateStatechartSource(decisionSource, { contract: protocol })
const rejectedReset = await validateStatechartSource(candidate, { contract: protocol })
console.log(accepted.ok, rejectedReset.ok) // true false
console.log(rejectedReset.diagnostics[0]?.code) // host-protocol-effect
```

把同一个 `protocol` 作为 `contract` 传给 `loadLiveMachine` 或 `createLiveMachineStore` 即可在每次装载时检查。省略 `scenarios` 沿用静态检查。提供时至少写一个场景。根入口和浏览器入口都导出 `HostScenario`、`HostScenarioStep` 与 `HostExpectation`。

每个场景从全新离线 Actor 开始，不沿用真实绑定或上一场景的状态。按声明提供 `input`、常量布尔 `guards`、毫秒数 `delays` 和待决的 `actors`（如 `{ read: "pending" }`）。有默认体的守卫可以省略。启动是第 0 步，`steps` 中每步给出一个公开 `event` 或一段虚拟时间 `advanceMs`。只检查启动时可写 `steps: []`。

| 场景的 `initial` 和每一步可写的条件 | 检查方法                                                                                                                                      |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `allowedTargets`                    | 列出任一可接受的完整状态值，如 `["Approved", "Manual"]`。复合或并行状态用完整的 XState 值树，如 `[{ Flow: "Ready" }]`。省略不限，空数组无效。 |
| `status`                            | 默认要求 `"active"`，包括未写 `initial` 时的启动。只有最后一步可以要求 `"done"`。Actor 出错也会拒绝，即使快照仍显示原状态。                   |
| `allowedEffects`                    | 省略不限，`[]` 禁止本步全部可观察效果。非空列表只限制允许的名字，不要求发生，也不限制次数和顺序。                                             |

效果包含进入、退出和转移动作（如 `write`）、`raise:NEXT`、`emit:Saved`、待决调用的 `start:read` 与 `stop:read`、命名延迟求值 `delay:pause`、计时器安排 `timer:schedule` 和取消 `timer:cancel`。会计入处理内部事件时追加的效果。守卫按纯查询处理，规则、上下文赋值和回放结束后的清理不计入。要限制赋值可在静态能力清单中排除 `assign`。要求精确的调用次序或规则结果时用[离线断言](#在进程内断言规则与状态)。

每个场景在首个失败观察点停止，同一步可同时报告 `host-protocol-target`（状态不符）、`host-protocol-status`（意外终止或未按要求完成）、`host-protocol-effect`（额外效果）。示例定位到新增的 `write`，消息包含 `scenarios[0].steps[1]`、第 2 步和 `RESET`。数据错误、缺失离线绑定、不支持的模型或超出[默认回放预算](MCP.md#回放预算)会返回 `host-protocol-unchecked`，同样拒绝安装。预算按场景独立计算，不继承 Live 的 `maxSteps`。

**通过只说明给出的场景满足这些条件。** 每步检查处理结束后的稳定状态，不能据此判断某条边必然被选中。例如，忽略一个事件也可能留下允许的状态。其他输入、守卫返回值、事件顺序、未推进的时间、待决调用的完成或失败以及真实宿主实现均未覆盖。裁决名、复位事件名和效果许可由宿主提供。要禁止整个模型在任意分支使用某种能力，请用[静态限制](#限制模型能力)。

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

`simulateStatechartSource` 和 `testStatechartSource` 另有独立的 `maxMachineSteps` 和 `maxExpressionSteps`，分别限制整次回放的机器工作量和表达式求值次数。两者都默认 10,000，允许 1 至 100,000 的整数。超限时 `error.code` 为 `step-limit`，可从 `error.limit` 读取类别、用量和上限。根入口和 `/browser` 都导出 `SimulationLimit` 类型。若类别为 `xstate-iterations`，单次启动或事件处理已触及独立的内部迭代上限 10,000。所有类别和步号见[回放预算](MCP.md#回放预算)。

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
