# 用 MCP 回放状态机并核对轨迹

安装 `@stateclause/compiler` 后，把客户端的 stdio 命令设为 `pnpm exec statechart-mcp`。两个工具都只接收自包含的 `.sc` 文本和 JSON 数据。每次调用从新机器和时间零点开始。Node.js 和浏览器宿主可直接用[进程内函数](LIVE-MACHINE.md#在进程内断言规则与状态)处理相同的请求，无需启动 MCP 服务。下面的 JSON 可直接作为 `tools/call` 的 `arguments`。

## 先用 `simulate_sc` 观察行为

```json
{
  "source": "machine Lamp { events { ON } actions { lit } initial idle state idle { on ON -> active / lit } state active { after 1ms -> idle } }",
  "steps": [{ "event": { "type": "ON" } }, { "advanceMs": 1 }]
}
```

`trace[0]` 是启动后的快照。发送 `ON` 后，`trace[1]` 的 `state` 为 `"active"`，`calls` 为 `["lit"]`。推进 1 毫秒后回到 `"idle"`。每一步只记录从上一步以来按顺序发生的调用。复合态和并行态使用 XState 的嵌套状态对象。

## 再用 `test_sc` 固定期望

提供启动时的 `initial`，并给每一步加上 `expected`。期望的 `state` 最多嵌套 64 层对象，超出时在回放前返回 `invalid-arguments` 和对应的步骤号。建议先从业务约束确定预期，再与观察到的结果核对。

```json
{
  "source": "machine Lamp { events { ON } actions { lit } initial idle state idle { on ON -> active / lit } state active { after 1ms -> idle } }",
  "initial": { "state": "idle", "calls": [] },
  "steps": [
    { "event": { "type": "ON" }, "expected": { "state": "active", "calls": ["lit"] } },
    { "advanceMs": 1, "expected": { "state": "idle", "calls": [] } }
  ]
}
```

把第一步的 `["lit"]` 改为 `[]` 即可复现失败。工具在第 1 步停止，`divergence` 给出 `step`、`expected` 和 `actual`，轨迹包含发生差异的快照。启动时就不符合预期则是第 0 步。

运行 `pnpm run example:gate` 可用[有状态工具门控](../examples/README.md#回放-agent-工具门控)对照生成的 Actor，观察一次错误审批预期如何被定位。计数、动作实参和终态输出可在 Actor 上另行核对。

## 同时断言规则结果

在 `simulate_sc` 请求中加 `"traceRules": true`，每个快照会带上 `rules` 数组。`test_sc` 可在 `initial` 或任意 `expected` 中增加 `"rules": [{ "ruleset": "route", "value": "review" }]`。数组按实际执行顺序记录守卫、`match` 和 `choice` 使用的规则结果。短路跳过的调用不会出现，重复执行的规则会出现多次。断言直接比较转移时的结果，不会用更新后的上下文重算。省略 `rules` 保持仅比较 `state` 和 `calls`，空数组要求该步没有规则求值。

JSON 不能直接表示 `undefined`。规则值中的缺值会写成 `null`，同时在该条决策的 `undefinedPaths` 里用 JSON Pointer 标出相对于 `value` 的位置。例如 `{ "ruleset": "maybe", "value": null, "undefinedPaths": [""] }` 表示规则返回 `undefined`。`Option.Some(undefined)` 的路径是 `"/value"`，数组首项的路径是 `"/0"`。没有标记的 `null` 仍然是 `null`。可以把 `simulate_sc` 的观察值原样用于 `test_sc`。

门控示例第一步进入 `Pending` 并调用 `seekApproval`。即使这两项相同，把 `route` 的预期写成 `"allow"` 仍会得到 `assertion-failed`，可从 `divergence.actual.rules` 读到真实值 `"review"`。

## 输入与执行范围

- `source` 包含用到的声明，有多台机器时用 `machine` 指名。`input` 只填写模型声明的启动字段。每步在 `event` 和 `advanceMs` 中二选一，只能从外部发送声明过的公开事件。时间增量和累计毫秒数必须是非负安全整数。
- `guards` 按名称给出布尔常量，省略有默认体的守卫时执行默认体。`delays` 按名称给出非负整数毫秒。声明的外部 Actor 需显式给出待决替身，例如 `"actors": { "probe": "pending" }`，可验证启动和离开状态时的取消。要执行宿主动作或测试异步成功和失败，可使用 `loadLiveMachine`。子机编排请用生成的 Actor 测试。
- `calls` 记录宿主动作名、到达的宿主守卫及结果（如 `locked:false`）、`start:probe` / `stop:probe`、`raise:STEP` / `emit:SEEN`。不执行宿主代码或 I/O。模型的纯判断与规则仍按声明求值，规则归因见 `eval_sc_ruleset`。

## 回放预算

`simulate_sc` 和 `test_sc` 的三个预算参数都可省略，默认各为 10,000。每项都要求范围内的整数，非法值返回 `invalid-arguments` 并在消息中指出参数名和范围。三个参数控制的计数从本次启动开始累计，每次调用重新分配。调整一项不会提高其他上限。

| `error.limit.kind`  | 计数方式                                                          | 参数与范围                         |
| ------------------- | ----------------------------------------------------------------- | ---------------------------------- |
| `source-length`     | 源码的 UTF-16 码元数                                              | 固定 131,072                       |
| `commands`          | `steps` 中的命令总数                                              | `maxSteps`，1 至 10,000            |
| `timer-callbacks`   | 实际触发的定时回调数，已取消的回调不计                            | 同用 `maxSteps`，与命令分开计数    |
| `machine-steps`     | 选中的转移、动作（含 `raise` 和 `emit`）及调用的宿主守卫          | `maxMachineSteps`，1 至 100,000    |
| `xstate-iterations` | XState 在单次宏步内的循环迭代，包括处理区域完成事件和检查是否稳定 | 固定 10,000                        |
| `expression-steps`  | 表达式求值，包括事实、规则臂、模式匹配和参数                      | `maxExpressionSteps`，1 至 100,000 |

一次启动或一次事件处理可能引发多次内部迭代。例如并行区完成后立即重入，XState 会处理多个区域的完成通知，即使没有选中转移也会消耗迭代次数。`xstate-iterations` 表示这一次处理未能在上限内稳定。请检查立即重入或内部事件循环。调高 `maxMachineSteps` 只影响整次回放的机器工作量。

超限时 `error.code` 仍为 `step-limit`。`error.limit.max` 是生效的上限。源码和命令在启动前检查，`used` 是请求总量，`trace` 为空且没有 `replay`。源码超长没有步号，命令过多时 `error.step` 指向第一条超额命令。运行中 `used` 包含首次超限的那一次尝试，`error.step` 从启动的 0 开始，轨迹只保留此前完成的快照。预算耗尽直接结束回放，策略的兜底分支和 `invoke.onError` 无法接管。

例如一张 `first` 表依次检查 41 个不匹配的数值相等条件，最后命中 `_ => true`。每次守卫求值消耗 166 步，连续发送 120 个事件需要 19,920 步。默认预算在第 61 个事件得到 `error.limit = { "kind": "expression-steps", "used": 10001, "max": 10000 }`。在返回的 `replay` 中加上 `"maxExpressionSteps": 20000` 后即可重新运行。若 `kind` 是 `machine-steps` 或 `timer-callbacks`，先排查自触发事件或零延迟循环。

## 结果与错误

`validate_sc`、`outline_sc`、`simulate_sc` 和 `test_sc` 的工具结果都提供 `structuredContent`。先检查 JSON-RPC 响应的顶层 `error`（数值代码，如非法消息或未知方法），再读取 `result.structuredContent`。四个工具共享 `ok`、`machineName`、`diagnostics`、`errorCount`、`warningCount`。静态错误带 `error.code = "invalid-source"`，场景不符带 `error.code = "assertion-failed"` 和 `divergence`，无须解析展示文本。为了兼容现有客户端，静态检查发现源码错误时仍返回普通工具结果，回放失败或请求参数无效时带 `isError: true`。

两个回放工具还提供 `trace`。请求通过格式及大小检查后，`replay` 可以原样交回同一工具。失败时 `error` 含稳定的 `code`、可读的 `message` 和可定位时的 `step`。运行中断只保留已完成的快照。

| `error.code`                             | 处理方法                                  |
| ---------------------------------------- | ----------------------------------------- |
| `invalid-arguments`、`invalid-source`    | 核对请求字段或按 `diagnostics` 修正模型   |
| `machine-required`、`unknown-machine`    | 提供机器声明并检查 `machine`              |
| `invalid-input`、`invalid-event`         | 检查启动字段、公开事件名和载荷类型        |
| `missing-binding`、`unsupported-feature` | 补齐离线替身，或改用生成的 Actor          |
| `step-limit`                             | 按[回放预算](#回放预算)核对 `error.limit` |
| `simulation-failed`                      | 检查求值或执行时的错误信息                |
| `assertion-failed`                       | 从 `divergence` 的首个差异定位            |

单独求值规则时，`eval_sc_ruleset.input` 与 CLI `eval -i` 的 JSON 一致。可传 `context` 和 `event`，指定 `ruleset` 时用 `arg`，批量时用按表名索引的 `args`。混传、错位或未知输入键（如 `ctx`）都会报错。MCP 不读取 `@文件`。
