# StateClause 与 XState v6 能力对照表

基线包含双目标包、静态结构检查与 TASK-37 的恢复实验。[工作区版本配置](../pnpm-workspace.yaml)和[锁文件](../pnpm-lock.yaml)固定 **xstate@6.0.0-beta.14**。`generate`、Web 与 [`emit-pkg`](EMIT-PKG.md) 共用 [v6 生成器](../packages/statechart-compiler/src/v6/emit.ts)。生成目标与分流边界见 [ADR 0015](adr/0015-single-target.md)。

本表从 [`.sc` 语法](DSL-SYNTAX.md)出发。**支持**表示语法和生成器均有实现，**部分**只覆盖列出的形式，**缺口**表示缺少专用声明，**非目标（Non-Goal）**表示明确不纳入语言，**宿主**表示由消费项目负责。表中的缺口仅描述 StateClause，不能据此判断上游 beta 的支持范围。

## 状态与转移

| 能力                     | 状态   | 当前映射和限制                                                                                             | 核对入口                                                                                                                     |
| ------------------------ | ------ | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 原子态、复合态、初始态   | 支持   | 嵌套 `state` 生成 `states` 和 `initial`。只有一个子态的普通复合态可补初始态                                | [IR 转换](../packages/statechart-compiler/src/ir/lower.ts)                                                                   |
| 并行态                   | 支持   | `parallel` 生成 `type: "parallel"`，每个 region 对应一个含初始态的子节点                                   | [并行结账](../examples/models/basics/checkout-parallel.sc)                                                                   |
| 终态                     | 支持   | `final` 生成 `type: "final"`，不能声明出边或钩子                                                           | [结账产物](../apps/web/src/generated/checkout-flow.machine.ts)                                                               |
| 容器完成                 | 支持   | 复合态在直接子态进入终态时触发 `onDone`，并行态等全部区域完成。嵌套终态不能声明输出                        | [支付路由](../examples/models/features/payment-routing.sc)                                                                   |
| 容器行为                 | 部分   | 普通 state 可声明 entry、exit、on、after、timeout、invoke。机器根、parallel 和 region 不能直接声明这些行为 | `stateConfig`                                                                                                                |
| 事件转移与守卫           | 支持   | `on A \| B` 按事件展开，同事件按源码顺序尝试。守卫通过才将动作入队并返回目标，全部拒绝时事件可继续冒泡     | [轨迹对照](../scripts/compare-emitted-actors.mjs)                                                                            |
| 事件描述符               | 部分   | 引用已声明事件，缺少通配和显式禁止转移                                                                     | `EventTransition`                                                                                                            |
| 目标寻址                 | 部分   | 支持同级、直接子态及限定路径。无自定义节点 ID 或多目标数组                                                 | `renderEdge`                                                                                                                 |
| 自转移、重入与无目标转移 | 支持   | 无目标转移保留活动子态。普通自转移不重跑本态生命周期，参数化自转移保留输入。显式 reenter 需传全目标参数    | [控制流测试](../packages/statechart-compiler/tests/control-consumer.mts.txt)                                                 |
| 延迟转移                 | 部分   | after 支持 ms、s、m、h 和本机命名延迟，按毫秒或名称分组。宿主同步计算毫秒数                                | [交通灯](../examples/models/basics/traffic-light.sc)、[计时事件测试](../packages/statechart-compiler/tests/emit-pkg.test.ts) |
| 状态超时                 | 支持   | 每个普通 state 最多一条固定或命名 timeout，生成 timeout 和 onTimeout。可与 after 共存，退出时取消          | [文档编辑器](../examples/models/features/document-editor.sc)                                                                 |
| 纯路由                   | 支持   | `choice` 每次进入只求值一次规则集或上下文路径。分支必须确定目标，可传参和赋值，禁止动作                    | [路由测试](../packages/statechart-compiler/tests/choice-actor.test.ts)                                                       |
| 无事件转移               | 非目标 | 不支持 `always`。进入时立即分流用 `choice`，`after 0ms` 仍走定时器                                         | `Transition`                                                                                                                 |
| 历史状态                 | 支持   | 复合态和 region 可声明浅深历史与同层回退。仅恢复节点，不能跳过状态输入与 where                             | [控制流测试](../packages/statechart-compiler/tests/control-consumer.mts.txt)                                                 |

## 数据、守卫与动作

| 能力               | 状态 | 当前映射和限制                                                                                                                                                       | 核对入口                                                                          |
| ------------------ | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| 类型与上下文       | 部分 | `setup` 的 `schemas` 描述 context 和 events。每个 Actor 独立初始化。直接声明的 string、number、boolean 有默认值，允许 `undefined` 的 Union、别名可省略，其余须赋初值 | [生成目标测试](../packages/statechart-compiler/tests/generate-target.test.ts)     |
| 机器输入与输出     | 支持 | 机器 `input` 只用于初始化 context。声明 `output` 时，所有顶层终态都要提供结果                                                                                        | [支付凭据](../examples/models/features/payment-receipt.sc)                        |
| 状态参数与约束     | 支持 | 普通 state 可声明局部参数。initial 传常量，外部转移按位置传参。`where` 窄化上下文，写入仍需 `assign`                                                                 | [支付状态](../examples/models/features/payment-status.sc)                         |
| 事件载荷           | 部分 | 按事件声明字段。跨事件的钩子与调用输入可能缺字段，读取必填参数时检查缺失值。宿主仍需验证外部输入                                                                     | [字段读取](../packages/statechart-compiler/src/v6/types.ts)                       |
| 参数化守卫、动作   | 支持 | `implement<Name>` 接收同步 boolean 守卫和 void 动作。按声明顺序传参，有上下文字段时末尾追加含只读 context 和 event 的作用域                                          | [订单产物](../apps/web/src/generated/order-flow.machine.ts)                       |
| 纯谓词             | 支持 | `predicate` 显式传参，按值从左到右求值。与 `guard name` 和 `ruleset name` 组合时跨叶子短路。                                                                         | [双入口及规则差分](../packages/statechart-compiler/tests/predicate-actor.test.ts) |
| 字段判等           | 支持 | `toBe(path, literal)` 只用于守卫，检查字段字面量域，短路时跳过读取，不向外收窄。                                                                                     | [双入口测试](../packages/statechart-compiler/tests/builtin-guard.test.ts)         |
| 宿主守卫默认体     | 支持 | 有体槽可省略。Pure 与 Effect 在绑定时选择实现，宿主返回 `false` 仍优先。                                                                                             | [退款审核](../examples/models/features/guard-defaults.sc)                         |
| 宿主守卫组合       | 支持 | `not` 和 `!` 同义，优先于 `and` 和 `or`。支持括号，按到达顺序短路调用。                                                                                              | [双目标测试](../packages/statechart-compiler/tests/guard-actor.test.ts)           |
| 规则表输入与结果   | 支持 | 事件域后可放一个具名业务参数，也可只传业务值。局部推断结果，`collect` 标注整表数组。                                                                                 | [ReviewDesk](../examples/models/features/rule-inputs.sc)                          |
| 可选事件域         | 支持 | 机内显式传 `Option.Some(event)` 或 `Option.None`，不向规则泄漏计时器或完成标签。                                                                                     | [BidWindow](../examples/models/features/optional-events.sc)                       |
| 规则守卫           | 支持 | `ruleset name` 可与宿主调用组合、取反。只用无 `fails` 且返回布尔值的 `first`。普通表要求 `_`，可选表要求有值全覆盖与 `None`。                                        | [费用审核](../examples/models/features/expense-review.sc)                         |
| 状态判断           | 缺口 | 无内建的当前状态谓词                                                                                                                                                 | [转移守卫](DSL-SYNTAX.md#转移守卫)                                                |
| 上下文更新         | 支持 | 事件、定时、match、容器完成和 invoke 分支支持 `assign` 浅补丁。所有右值和转移动作读旧快照，entry 和终态输出读新快照                                                  | [运行测试](../packages/statechart-compiler/tests/assignment-actor.test.ts)        |
| 内部事件与取消     | 部分 | internalEvents 只能由 raise 触发，按入队顺序处理。无显式 cancel                                                                                                      | [事件消费者](../packages/statechart-compiler/tests/event-consumer.mts.txt)        |
| 消息与动态子 Actor | 缺口 | 无消息转发、动态 spawn 或显式 stopChild。invoke 随调用状态启停                                                                                                       | `ActionCall`                                                                      |
| 动作编排和对外事件 | 部分 | emitted 声明通知类型，emit 交给 actor.on 监听器，不触发本机转移。无专用 log                                                                                          | [付款通知](../examples/models/features/receipt-notice.sc)                         |
| 标签与元数据       | 部分 | state 和 parallel 可声明 tags，由快照 hasTag 查询。无 meta 或 description                                                                                            | [控制流测试](../packages/statechart-compiler/tests/control-consumer.mts.txt)      |

## Actor 与运行环境

| 能力                     | 状态 | 当前映射和限制                                                                                                 | 核对入口                                                                                                                                  |
| ------------------------ | ---- | -------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| 异步调用                 | 部分 | `createAsyncLogic` 将 input 元组展开为位置参数，末尾追加 AbortSignal。宿主返回 Promise，退出状态时须响应取消   | [调用生成器](../packages/statechart-compiler/src/v6/invoke.ts)                                                                            |
| 调用结果与分支条件       | 支持 | v6 的 `invoke` 可直接匹配 `event.output`。事件、调用结果和 `choice` 的 `if` 为假时继续，只有无条件分支证明穷尽 | [库存预留](../examples/models/features/stock-reservation.sc)、[双目标 Actor](../packages/statechart-compiler/tests/routing-actor.test.ts) |
| 完成与失败               | 支持 | invoke 内的 onDone、onError 可用守卫与动作。成功交付 Err 走 onDone。Pure 拒绝值为 unknown，Effect 保留 Cause   | [调用测试](../packages/statechart-compiler/tests/invoke.test.ts)                                                                          |
| Effect 入口              | 支持 | `emit-pkg --effect` 生成独立子路径。按槽位限制服务，按别名推导实际依赖，最多十条调用边                         | [绑定手册](EMIT-PKG.md#effect-与服务绑定)、[安装验收](../scripts/smoke-effect-pkg.mjs)                                                    |
| 操作契约                 | 支持 | Effect Actor 省略 `fails` 时 E 为 never。Actor 和 Action 用 `requires` 限制服务，Guard 和 Delay 纯同步         | [支付查询](DSL-SYNTAX.md#操作契约与命名延迟)、[契约测试](../packages/statechart-compiler/tests/operation-contract.test.ts)                |
| 身份与快照               | 缺口 | 无自定义调用 id、systemId 或 onSnapshot。children 别名仅用于绑定                                               | `Invoke`                                                                                                                                  |
| 子机复用与其他逻辑       | 部分 | 仅 emit-pkg 支持同目录子机。具名传参，按别名绑定，退出调用态取消。无跨目录或任意外部逻辑来源                   | [子机消费者](../packages/statechart-compiler/tests/child-consumer.mts.txt)                                                                |
| 启动、订阅、持久化与检查 | 宿主 | 工厂返回绑定逻辑。宿主创建和停止实例、订阅并管理快照。尚无异步子机跨重启恢复保证                               | [模拟时钟](../packages/statechart-compiler/tests/simulate.test.ts)、[恢复探针](../experiments/xstate-v6/probes/README.md)                 |

[上游编排探针](../experiments/xstate-v6/probes/README.md#异步编排与恢复task-128)对照原生 Actor、Effect Actor 与纯转移的异常处理。当前 `.sc` 的 `onError` 只处理调用失败。`onDone` 中的求值异常不会回到同一调用的 `onError`。普通状态支持 `timeout`，独立的调用超时仍未开放。

[恢复实验](../experiments/xstate-v6/probes/README.md#恢复边界task-37)仅验证同一进程内的 JSON 往返。在父子机完成竞态中，完整 Durable 检查点能保留排队的完成事件，单独保存快照可能丢失该事件。中断并恢复挂起的调用可能重复外部写入。显式模型版本不符且未提供迁移时，恢复会失败。没有版本和上下文校验时，恢复成功也可能保留旧类型的字段。Store 的发布序号不能证明模型兼容。

`fails unknown` 允许任意业务失败。省略 `fails` 仍可使用 `onError`。Effect 的缺陷和自中断也会经 `EffectFailure` 传入原始 Cause。父机取消时执行清理，不补发完成或错误事件。

## 静态校验、数据投影与代码生成

**`structure.dataOnly` 只说明能否导出独立的纯数据定义。** 例如下面的 `Gate` 需要读取和更新上下文。它没有可导出的 `definition`，但生成的 XState 机器可以执行守卫。

```sc
machine Gate {
  context { ready: boolean = false }
  events { GO ENABLE }
  initial waiting
  state waiting {
    on GO [toBe(ctx.ready, true)] -> ok
    on ENABLE assign { ready = true }
  }
  final ok
}
```

在已安装 `@stateclause/compiler` 和 `xstate@6.0.0-beta.14` 的 ESM 项目中，把上例存为 `gate.sc`，运行下列命令。

```sh
pnpm exec stateclause validate gate.sc --json
pnpm exec stateclause outline gate.sc --json
pnpm exec stateclause generate gate.sc -d out
```

1. 先从 `validate` 或 `outline` 的 `files[].ok` 和 `files[].diagnostics` **判断静态有效性**。`Gate` 的 `ok` 为 `true`，没有文件诊断。若为 `false`，按文件诊断修正源码后重试。
2. 查看 `files[].machines[].structure` **判断能否导出纯数据**。目前只有简单的扁平机器可投影。仅当 `dataOnly: true` 时，才能把 `definition` 单独保存成 JSON。`Gate` 的 `definition` 为 `null`，`structure.diagnostics` 中的 `UNSUPPORTED_STRUCTURE` 分别指向上下文、`GO` 守卫和 `ENABLE` 赋值。`effectsExecuted: false` 表示检查时没有执行宿主行为。浏览器的 `outlineStatechartSource` 和 MCP 的 `outline_sc` 从 `machines[].structure` 读取同一份[结构检查](../CONTRIBUTING.md#读取结构投影)。
3. 用 `generate` 的退出状态和输出文件**确认单机生成结果**。有子机调用时使用 [`emit-pkg`](EMIT-PKG.md)。若看到 `IMPLEMENTATION_REQUIRED`，根据诊断指出的源码位置和名称，按[绑定契约](EMIT-PKG.md#读取绑定契约)核对所需实现。`Gate` 没有待绑定的槽位。

最后**用真实 Actor 验证转移**。在 Node 26 中将下例存为 `run.mjs`，运行 `node run.mjs`，依次观察守卫拒绝、上下文更新和守卫放行。

```js
import { createActor } from "xstate"
import { implementGate } from "./out/gate.machine.ts"

const actor = createActor(implementGate({})).start()
try {
  for (const type of ["GO", "ENABLE", "GO"]) {
    actor.send({ type })
    const { value, status, context } = actor.getSnapshot()
    console.log(type, value, status, context.ready)
  }
} finally {
  actor.stop()
}
```

| [对照模型](../packages/statechart-compiler/tests/structure.test.ts) | 静态 `ok` | `dataOnly` 与 `definition`               | 生成和运行结果                                                                 |
| ------------------------------------------------------------------- | --------- | ---------------------------------------- | ------------------------------------------------------------------------------ |
| `Demo` 只有 `on GO -> ok`，无上下文和守卫                           | `true`    | `true`，有 JSON 定义                     | 生成成功，`GO` 直接到 `ok`                                                     |
| 上面的 `Gate`                                                       | `true`    | `false`，`null`，`UNSUPPORTED_STRUCTURE` | 生成成功。第一次 `GO` 仍在 `waiting`，`ENABLE` 设置 `ready`，再次 `GO` 到 `ok` |
| 将 `Demo` 目标改成未声明的 `missing`                                | `false`   | `false`，`null`，`INVALID_SOURCE`        | 校验失败，生成命令退出 1                                                       |
| 给 `Demo` 增加 `context { values: number[] }`                       | `true`    | `false`，`null`，`UNSUPPORTED_STRUCTURE` | 生成命令退出 1，数组上下文字段缺少初值                                         |

## 只读状态图和规则视图

从单段源码找出可能的转移、守卫或规则分支时，在 Node 中从 `@stateclause/compiler` 导入 `analyzeStatechartSource`，在浏览器打包时从 `@stateclause/compiler/browser` 导入同名函数。两端都接收包含完整声明的字符串，返回 `Promise<AnalysisSourceReport>`。同一字符串中的多台机器按声明顺序保留，外部文件不会自动加入分析。

```js
import { analyzeStatechartSource } from "@stateclause/compiler"

const source = `machine Retry {
  context { failures: number = 0 }
  ruleset route {
    | ctx.failures == 4 => "inspect"
    | ctx.failures >= 2 and ctx.failures <= 6 => "cool"
    | _ => "retry"
  }
}`
const report = await analyzeStatechartSource(source)
if (report.schemaVersion !== 1) throw new Error("Unknown view version")
if (!report.ok) throw new Error(JSON.stringify(report.diagnostics))
for (const machine of report.view.machines) {
  for (const rule of machine.rulesets) {
    for (const arm of rule.arms) {
      const { start, end, line } = arm.source
      console.log(machine.name, rule.name, line, arm.wildcard, source.slice(start, end))
    }
  }
}
```

### 第 1 版契约

`schemaVersion: 1` 标识整个报告的结构，与包版本、模型版本及运行快照无关。保持现有字段和含义时可以增加字段。移除字段、改变含义或新增必须特别处理的分支种类时要升级结构版本。消费端遇到未知版本应停止解读。报告是递归冻结的普通数据，可以整份经过 JSON 往返。反序列化后由调用方决定是否重新冻结。

- 成功时 `ok: true`，`view.machines` 含所有机器。顶层 `machineName` 只标记首台机器。只含规则的机器可以没有初态和状态。警告保留在 `diagnostics` 中。
- 失败时 `ok: false`，`view: null`。先查 `error.code` 和 `diagnostics`。源码有静态错误时返回 `invalid-source`，合法片段没有机器时返回 `no-machine`，无法完整表示声明时返回 `unsupported-structure`。同一源码中的任一机器出错都不会发布局部结果。
- `effectsExecuted: false` 表示没有绑定或执行宿主代码。静态视图保留守卫引用和声明，无法断言宿主实际允许哪条边。即使原投影的 `structure.dataOnly` 为 `false`，仍可读取这份视图。要取得纯数据 XState 定义，仍需单独检查原投影。
- `source` 的 `uri` 固定为 `memory:///source.sc`，`start` 和 `end` 是相对原字符串、从零开始的 UTF-16 偏移，左闭右开，`line` 从 1 开始。显式初态引用另有 `initialSource`。诊断的行列均从 1 开始，结束位置不计入范围。

### 怎样追踪一条边

1. 从机器的 `states` 递归访问 `children`。`initial` 指向直接子节点的名称，复合态仅有一个实际子态时可能由编译器补齐，此时没有 `initialSource`。`path` 和 `target` 使用机器内的点分路径，包含并行区域名，如 `Fork.A.Open`。
2. 按源码顺序查 `transitions`。`event` 和 `match` 用 `event` 给出触发名，共享事件逐项展开。`after` 和 `timeout` 保留 `delayMs` 或命名 `delay`。普通边可有 `guard`、`targetArgs`、`reenter`、`assignments` 和有序 `actions`。省略 `target` 的无目标边仍会执行声明的效果。
3. 另查 `choice.arms`、`history.target`、容器完成的 `onDone` 和 `invokes[].branches` 中的 `onDone`、`onError`。调用成功的分流位于 `match.arms`。只看 `transitions` 不能判断状态有无出边。
4. 守卫树保留 `and`、`or`、`not`、`group`、`predicate`、`literalEq` 与 `ruleset`。没有 `kind` 的守卫以 `name` 和 `args` 引用宿主槽位，默认体见 `slots[].defaultBody`。同一触发的多个分支按声明顺序尝试，保留无守卫的兜底分支。
5. 事件 `match` 用 `ruleset` 查同机的 `rulesets`。按 `strategy` 解释有序 `arms`，其中显式 `_` 臂有 `wildcard: true`，其他臂有 `condition` 和 `conditionSource`。比较节点保留 `subject`、`op`、`right`，逻辑节点保留子树。可选事件的 `Some` 和 `None` 都保留条件。规则结果和转移目标之间还隔着匹配分支，需按序检查 `pattern` 与可选 `where`。只有不带 `where` 的 `wildcard` 模式才无条件兜底。

[消费方示例](../packages/statechart-compiler/tests/runtime/analysis-consumer.test.ts)逐个检查失败计数 1 到 7。计数 2 到 6 通常进入冷却，唯独 4 先命中人工复核。把等式改到 5，例外随之移动。把范围分支提到等式前面，例外消失。示例只解释自己支持的数值比较与交集，遇到其他条件会停止。业务范围和单点判断均由下游决定。

## StateClause 扩展与验证边界

- [订单风控](../examples/models/basics/risk-order.sc)使用机器输入和 `ruleset` 模式分流。[情绪输入](../examples/models/basics/emotion-intake.sc)还用 `facts` 派生事实。[规则生成器](../packages/statechart-compiler/src/v6/rules.ts)支持 first、collect、sum、max 和 [count](../examples/models/fog-harbor/fog-harbor.sc)。每次进入 `match` 决策只求值一次，分支判断和动作绑定复用同一结果。不同决策各自求值。
- [数值表达式](DSL-SYNTAX.md#数值表达式)可用于运行时规则、赋值、目标和调用实参及终态输出。Pure 与 Effect 对实际执行的算术及聚合逐步检查[有限性](SEMANTICS.md#有限数与求值错误)。[完整语法示例](../examples/models/features/full-syntax-tour.sc)中的 `scoreDelta` 演示小数、取负与四则运算。
- [订单校验](../examples/models/features/order-check.sc)用 `choice` 解构嵌套的查询结果与业务错误。模块与机器都禁止覆盖内建类型。
- [静态诊断](../packages/statechart-compiler/tests/machine-values.test.ts)检查机器输入、赋值与终态结果，重复写键报错，转移动作读取同一补丁写入的字段时警告。另见[状态输入与约束](DSL-SYNTAX.md#状态输入与-typestate-约束)、[纯路由与容器完成](DSL-SYNTAX.md#纯路由与容器完成)、[声明式控制流](DSL-SYNTAX.md#超时无目标转移重入与历史)、[内部事件与对外通知](DSL-SYNTAX.md#公开事件内部事件与对外通知)及[命名延迟](DSL-SYNTAX.md#操作契约与命名延迟)。
- [规则差分测试](../packages/statechart-compiler/tests/rule-differential.test.ts)对照 AOT 与[浏览器解释器](../packages/statechart-compiler/src/runtime/rule-evaluator.ts)。函数式机器导出含 `@code` 的 JSON 后，XState CLI 返回 `EVALUATOR_REQUIRED`。复现纯数据对照、类型正负例与 Actor 轨迹见[四层验证](../CONTRIBUTING.md#xstate-v6-四层验证)。
- 升级 XState 或修改[语法](../packages/statechart-compiler/src/language/statechart.langium)、[校验器](../packages/statechart-compiler/src/language/statechart-validator.ts)或生成器时同步复核基线。新增支持附可编译样例或产物，涉及时序、退出和取消时附运行断言。
