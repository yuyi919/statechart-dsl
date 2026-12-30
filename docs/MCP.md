# 用 MCP 回放状态机并核对轨迹

安装 `@stateclause/compiler` 后，把客户端的 stdio 命令设为 `pnpm exec statechart-mcp`。两个工具都只接收自包含的 `.sc` 文本和 JSON 数据。每次调用从新机器和时间零点开始。下面的 JSON 可直接作为 `tools/call` 的 `arguments`。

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

运行 `pnpm run example:gate` 可用[有状态工具门控](../examples/README.md#回放-agent-工具门控)对照生成的 Actor，观察一次错误审批预期如何被定位。`test_sc` 只接受 `state` 与 `calls` 两个断言字段。计数、动作实参和终态输出可在 Actor 上另行核对。

## 输入与执行范围

- `source` 包含用到的声明，有多台机器时用 `machine` 指名。`input` 只填写模型声明的启动字段。每步在 `event` 和 `advanceMs` 中二选一，只能从外部发送声明过的公开事件。时间增量和累计毫秒数必须是非负安全整数。
- `guards` 按名称给出布尔常量，省略有默认体的守卫时执行默认体。`delays` 按名称给出非负整数毫秒。声明的外部 Actor 需显式给出待决替身，例如 `"actors": { "probe": "pending" }`，可验证启动和离开状态时的取消。真实宿主动作、异步成功或失败、子机编排请用生成的 Actor 测试。
- `calls` 记录宿主动作名、到达的宿主守卫及结果（如 `locked:false`）、`start:probe` / `stop:probe`、`raise:STEP` / `emit:SEEN`。不执行宿主代码或 I/O。模型的纯判断与规则仍按声明求值，规则归因见 `eval_sc_ruleset`。
- 源码上限为 131072 个 UTF-16 码元。`maxSteps` 默认为 10000，允许 1 至 10000，分别限制输入步数和累计触发的定时器回调数。另有独立的机器工作量和表达式求值预算，各为 10000，避免内部事件或计算无限占用服务。

## 结果与错误

两工具的 `structuredContent` 与 `content[0].text` 中的 JSON 一致。检查 `ok`、`machineName`、`diagnostics` 和 `trace`。请求通过格式及大小检查后，`replay` 可以原样交回同一工具。失败时 `isError` 为真，`error` 含稳定的 `code`、可读的 `message` 和可定位时的 `step`。运行中断只保留已完成的快照。

| `error.code`                             | 处理方法                                 |
| ---------------------------------------- | ---------------------------------------- |
| `invalid-arguments`、`invalid-source`    | 核对请求字段或按 `diagnostics` 修正模型  |
| `machine-required`、`unknown-machine`    | 提供机器声明并检查 `machine`             |
| `invalid-input`、`invalid-event`         | 检查启动字段、公开事件名和载荷类型       |
| `missing-binding`、`unsupported-feature` | 补齐离线替身，或改用生成的 Actor         |
| `step-limit`、`simulation-failed`        | 检查输入规模、内部循环、定时器及求值错误 |
| `assertion-failed`                       | 从 `divergence` 的首个差异定位           |

单独求值规则时，`eval_sc_ruleset.input` 与 CLI `eval -i` 的 JSON 一致。可传 `context` 和 `event`，指定 `ruleset` 时用 `arg`，批量时用按表名索引的 `args`。混传、错位或未知输入键（如 `ctx`）都会报错。MCP 不读取 `@文件`。
