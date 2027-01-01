# TASK-130 开发交接

## 第一轮起点与分工

开发者 @codex 从 `e67a713` 起步，任务状态原为 To Do，三条验收项均未勾选。只处理离线回放的资源预算与失败信息。初审和终审各自复核，开发交接时保持 In Progress。

## 验收目标与验证计划

1. 分别触发源码长度、命令数、定时器回调、机器工作量和表达式计数限制。核对类别、用量、上限、适用步号、既有错误码和轨迹前缀。
2. 为机器和表达式分别设置显式预算，核验默认值、合法上下界、非法值及相互独立性。保留 `maxSteps` 的命令数和定时器双计数行为。
3. 用相同的 120 步事件比较 1 臂与 41 臂模型，在默认预算下复现第 61 步失败，只提升对应预算后重放成功。比对根入口、浏览器入口、MCP 模拟和断言路径，并检查策略无法吞掉资源错误。

先锁定复现和反例，再沿回放请求、离线绑定、时钟和错误映射实现，更新公开类型、工具说明及用户文档。验证覆盖定向 Vitest、边界、类型、构建及隔离消费。完整工作区门禁由协调者安排。

## 第一轮实现与证据

基线实测中，120 次 `CHECK(n: 41)` 都走兜底。1 个比较臂返回 121 个快照。41 个比较臂在第 61 个事件耗尽表达式预算，`maxSteps` 取 120 和 10,000 时结果相同，只能从消息辨别求值失败。新增测试首轮在旧实现上 9 项全失败，旧请求拒绝新增参数且没有 `error.limit`。随后实现并补充有限批次与原生错误恢复的边界检查。

### AC 1　定位耗尽的资源

根入口和 `/browser` 的 `SimulationFailure.limit` 使用同一个只读 `SimulationLimit`，MCP 的 `structuredContent` 与文本 JSON 同构。五类均保留 `error.code = "step-limit"`，表中数字来自 `packages/statechart-compiler/tests/runtime/replay-limits.test.ts`。预检用量是整个请求的大小，执行用量计入首次超额的尝试。

| `error.limit.kind` | 触发输入                                   | `used` / `max`    | `error.step` | 完成快照数 |
| ------------------ | ------------------------------------------ | ----------------- | ------------ | ---------- |
| `source-length`    | 65,538 个占两个 UTF-16 码元的表情          | 131,076 / 131,072 | 无           | 0          |
| `commands`         | 120 条命令，`maxSteps` 取 1                | 120 / 1           | 2            | 0          |
| `timer-callbacks`  | 每毫秒切换状态，先推进 1 毫秒再推进 2 毫秒 | 3 / 2             | 2            | 2          |
| `machine-steps`    | 两次事件，每次转移和动作各计一次           | 4 / 3             | 2            | 2          |
| `expression-steps` | 41 臂模型，默认预算                        | 10,001 / 10,000   | 61           | 61         |

`packages/statechart-compiler/src/runtime/machine/replay/request.ts` 在解析和回显前检查源码与命令数量。预检失败既无轨迹也无 `replay`。同目录的 `trace.ts` 在定时器触发前计数，已取消的计时器跳过。运行中 `index.ts` 根据完成快照数给出失败步号。启动时让两个入口动作各消耗一次机器和表达式工作量，分别将其中一项降到 1，两次都在第 0 步中断。断言不符、非法参数、模型错误和求值异常仍由原分类报告。

### AC 2　预算与边界

- `limits.ts` 区分固定输入边界与执行预算。`maxSteps` 默认及上限均为 10,000，命令和定时回调各自累计。源码上限仍为 131,072 个 UTF-16 码元，每步规则期望数组仍最多 10,000 项。两项新字段 `maxMachineSteps`、`maxExpressionSteps` 默认都为 10,000。本次选择 100,000 为显式请求的硬上界，涵盖 19,920 步样例并限制最多十倍默认工作量。两者允许 1 到上界的整数，省略沿用默认值。
- `request.ts` 的 `readSimulation` 直接复用 `simulationSchema` 给出的范围和默认值。用 0、负数、小数、100,001、超大安全整数、NaN、Infinity、字符串、null 和布尔值覆盖两个字段，均得到 `invalid-arguments` 和字段名。NaN、Infinity 仅在进程内传值，JSON 无此表示。
- `fixture.ts` 只给本次回放配置计数器。5,001 次转移加动作在默认机器预算的第 5,001 步中断。只把机器预算调至 10,002，表达式仍限 1，得到 5,002 个快照。内部事件自触发时把表达式调至 100,000，机器仍在第 10,001 次尝试中止。XState 自己还会计算定时投递和稳定检查，故其内部迭代保护至少维持原来的 10,000，降低机器预算至 1 仍允许一次有效的定时转移。
- `packages/statechart-compiler/src/runtime/rule-evaluator.ts` 只增加预算耗尽通知，沿用原计数和命中顺序，复制规则预算时一并保留通知。该模块不依赖回放、MCP 或 XState。未注入通知的 Live 仍抛 `RuleStepLimitError`。离线绑定记录首个耗尽原因，快照提交前和每个定时回调后都在 Actor 外核验。没有增加 DSL 语法、业务恢复语义或宿主 I/O。

### AC 3　同一输入跨入口重放

`replay-limits.test.ts` 的 `policy(41)` 依序比较事件值和 0 至 40，41 次未命中各消耗 4 步，兜底再消耗 2 步。每次 166 步，120 次正好 19,920 步。19,919 在最后一个事件中断。19,920 的完整轨迹与单臂对照相同。将 `maxSteps` 提到 10,000 并将机器预算提到 100,000 仍在第 61 步中断。

对构建后的 `dist/index.mjs`、`dist/browser.mjs` 和真实 `dist/mcp/main.mjs` 标准输入输出另做了四次对照。模拟和断言都各跑默认与 19,920 两档。逐份比较整个报告、MCP 文本 JSON、`structuredContent` 及 `isError` 标记，四组均一致，失败和成功分别得到 61、121 个快照。当模型同时有其他转移和待决调用的 `invoke.onError` 时，守卫内耗尽仍返回失败，不进入恢复态。

## 下一棒复核

从仓库根目录用 Node 26.15.0、pnpm 12.29.0 和项目内 Vite+ 1.10.0 执行。若是新检出，先运行 `pnpm install --frozen-lockfile`。下列路径展开使用 Bash。

```bash
pnpm --silent dlx backlog.md@1.57.4 task view TASK-130 --plain
pnpm run build:packages
pnpm exec vp run audit:boundaries
pnpm exec vp check packages/statechart-compiler/src/runtime/machine/replay packages/statechart-compiler/src/runtime/machine/index.ts packages/statechart-compiler/src/runtime/rule-evaluator.ts packages/statechart-compiler/tests/runtime/replay-limits.test.ts scripts/{smoke-compiler,smoke-packages,smoke-protocols}.mjs docs/{LIVE-MACHINE,MCP}.md .changeset/cozy-radios-fetch.md
pnpm exec tsc --noEmit -p packages/statechart-compiler/tsconfig.json
pnpm exec vp test run packages/statechart-compiler/tests/{runtime/replay-limits,source-replay,simulate,mcp-simulation,live-machine-differential,live-machine,browser-runtime,rule-differential,error-runtime,numeric-facts}.test.ts tests/architecture tests/workspace.test.ts tests/docs-drift.test.ts
pnpm run test:packages
pnpm run changeset status --since e67a713 --verbose
git diff --check e67a713 HEAD
```

重点复核新用例 `native recovery`。真实 XState 的状态级 `onError` 已执行时，模拟夹具仍须在快照前检查工作预算。相同测试也覆盖同一步内连续触发的定时器，防止后续回调超限覆盖首个失败。该测试用原生 XState 构造可恢复状态，当前 DSL 中只测试已有的 `invoke.onError`。

要单独复核打包后的 41 臂对照，构建后在仓库根目录运行下列命令。预期输出两组 `false 61`、`true 121`。程序会对照完整响应，任何差异都令进程失败。

```bash
node --input-type=module <<'JS'
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import * as node from "./packages/statechart-compiler/dist/index.mjs"
import * as browser from "./packages/statechart-compiler/dist/browser.mjs"

const arms = Array.from({ length: 41 }, (_, i) => "| event.n == " + i + " => false")
const source = `machine Policy {
  events { CHECK(n: number) }
  ruleset permit(event: CHECK) strategy first -> boolean {
    ${arms.join("\n")}
    | _ => true
  }
  initial A state A { on CHECK [ruleset permit(event)] -> A }
}`
const steps = Array.from({ length: 120 }, () => ({ event: { type: "CHECK", n: 41 } }))
const initial = { state: "A", calls: [] }
const cases = [
  ["simulate_sc", "simulateStatechartSource", { steps }],
  ["test_sc", "testStatechartSource", { initial, steps: steps.map(s => ({ ...s, expected: initial })) }],
]
for (const [name, api, scenario] of cases) {
  for (const budget of [{}, { maxExpressionSteps: 19920 }]) {
    const args = { source, ...scenario, ...budget }
    const params = { name, arguments: args }
    const input = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params }) + "\n"
    const out = execFileSync(process.execPath,
      ["--disallow-code-generation-from-strings", "packages/statechart-compiler/dist/mcp/main.mjs"],
      { input, encoding: "utf8", timeout: 60000 })
    const { result } = JSON.parse(out)
    const runNode = node[api]
    const runBrowser = browser[api]
    const report = await runNode(args)
    assert.deepEqual(report, await runBrowser(args))
    assert.deepEqual(report, result.structuredContent)
    assert.deepEqual(report, JSON.parse(result.content[0].text))
    assert.equal(Boolean(result.isError), !report.ok)
    assert.equal(report.ok, Boolean(budget.maxExpressionSteps))
    assert.equal(report.trace.length, report.ok ? 121 : 61)
    if (!report.ok) {
      assert.equal(report.error.code, "step-limit")
      assert.equal(report.error.step, 61)
      assert.deepEqual(report.error.limit, { kind: "expression-steps", used: 10001, max: 10000 })
    }
    console.log(name, report.ok, report.trace.length)
  }
}
JS
```

## 开发结论与范围

本轮三项均具备开发验证证据，交初审独立复核。未发现需新增草稿的待裁定问题。

- 包构建 7 项任务全部成功。边界粗筛覆盖 326 个文件，新增 0 项、既有 21 项、过期 0 项。未调整基线。既有大文件 `rule-evaluator.ts` 的改动局限于原有预算计数和异常通知，仍为 673 行。回放决策与可变计数均留在回放目录，MCP 只使用该目录的公开入口。
- 定向 `vp check` 与完整编译器 `tsc --noEmit` 通过。测试夹具首次静态检查时传给 MCP 的请求缺少字符串索引签名，改为传入同字段的数据对象后通过。定向 Vitest 共 13 个文件、180 项测试全部通过，其中新文件 11 项。上方独立脚本实跑 4 组通过。
- `pnpm run test:packages` 通过，包括 `scripts/smoke-packages.mjs` 的独立类型消费者、`scripts/smoke-compiler.mjs` 禁止动态代码生成的浏览器包和 `scripts/smoke-protocols.mjs` 的 MCP 标准输入输出超限与后续恢复。浏览器验证覆盖公开子路径和隔离打包执行，未启动浏览器界面。完整工作区门禁由协调者另行安排。
- `docs/MCP.md` 和 `docs/LIVE-MACHINE.md` 已说明范围、诊断和重试。Changesets 初次运行状态检查时尚未跟踪新记录，暂存后已识别 `.changeset/cozy-radios-fetch.md` 的编译器 minor 与扩展随依赖 patch。未执行升版或发布。构建未改变受控生成文件。
- 独立复核时先看默认与显式预算的差异，再核对失败步前缀、预检不回显、失败后下一请求隔离和其他错误分类。初审、终审各自记录结论，终审通过后再由协调者核销。

## 第二轮开发返工

本轮从 `81b2551` 开始。已阅读初审第一轮记录，原结论为 2/3，AC 1 因误报内部迭代计数退回，同时开发记录中的复核脚本触发了文档相对链接门禁。AC 2、AC 3 初审已通过，本轮继续回归。保留上一轮实测与当时结论，以上复核脚本仅调整两处调用写法。

- 重放 `review.md` 中的并行区域完成重入模型。修复前，机器预算为 1 时正确返回机器计数 2/1。预算改为 5,000 或 10,000 都返回机器计数 10,001/10,000。检查锁定的 XState 6.0.0-beta.14 可见，`InfiniteTransitionError` 来自单次宏步的内部循环。处理区域完成事件和稳定检查也会迭代，不能用该循环次数代替累计转移、动作及宿主守卫数量。
- 单独运行 `pnpm exec vp test run tests/docs-drift.test.ts --maxWorkers=1 --testTimeout=30000`，修复前 7/8，开发记录中的动态索引紧接函数调用，被链接检查识别成指向 `args` 的相对链接。第一轮 180/180 是写入完整交接脚本之前的结果，未覆盖提交后的这份文档。现先取出函数再调用，保持脚本可执行，未修改文档检查器。

### 第二轮补正与定位

先在 `packages/statechart-compiler/tests/runtime/replay-limits.test.ts` 增加五个并行重入回归用例。用 `pnpm exec vp test run packages/statechart-compiler/tests/runtime/replay-limits.test.ts -t iteration --maxWorkers=1` 在旧实现上运行，只有预算 1 的对照通过。其余四项都误报为 `machine-steps`，增额至 20,000 时内部迭代上限也随之升至 20,000。

相对 `packages/statechart-compiler/src/runtime/machine/replay/` 的补正如下。

- `limits.ts` 为一次宏步的内部迭代单列 `maxInternalIterations`，保留既有 10,000 次防循环保护。`fixture.ts` 将此值固定传给 XState，累计机器工作量继续单独受 `maxMachineSteps` 控制。一个定时转移的机器预算低至 1 仍能完成。
- `index.ts` 将 `InfiniteTransitionError` 单列为 `xstate-iterations`。锁定版本先递增迭代计数，再在大于 `maxIterations` 时抛错，所以 `used` 是首次越界的 `maxIterations + 1`。只有实际的转移、动作、守卫计数耗尽才报告 `machine-steps`。两者仍用 `step-limit`，保留步号和成功轨迹前缀。
- `request.ts` 中的工具参数说明、公开 `SimulationLimit` 类型及 `docs/MCP.md`、`docs/LIVE-MACHINE.md` 已同步区分这两种计量。所有请求参数的默认值及允许范围不变。

复核时先构建，再跑初审第一轮中并行区模型的命令和本文上方的 41 臂脚本。初审反例实测启动步 0，机器预算 1 时报 `machine-steps` 2/1，5,000 和 10,000 均报 `xstate-iterations` 10,001/10,000，三次均无模型诊断。省略预算和从 `Idle` 通过 `GO` 进入并行区的增额路径由新测试覆盖。41 臂两组工具均返回预期的 61 和 121 个快照。

### 第二轮验证与交接

- 上方构建 7/7，边界粗筛新增 0 项、过期 0 项，定向 `vp check` 和完整编译器 `tsc --noEmit` 通过。上方 13 文件定向命令追加 `--maxWorkers=2 --testTimeout=30000` 后 185/185 通过，包含本任务 16 个回归用例。未改变仓库默认测试配置。
- 另外将初审的并行模型改为 `events { GO } initial Idle state Idle { on GO -> A }` 再进入原来的 `parallel A`。令模拟工具的机器预算为 5,000、断言工具为 100,000，断言期望初态和第一步均为 `Idle` 且调用为空。对照 dist 的根入口、browser 与真实 MCP stdio，两个工具都在第 1 步报告 `xstate-iterations` 10,001/10,000，仅保留初始 `Idle`，没有让断言差异覆盖资源错误。
- 复审请核对以上两项退回原因分别消除，检查极小预算的定时转移仍成功，并在写完所有交接材料后单独执行下列文档及边界门禁。完整工作区门禁仍由协调者安排，本轮没有新增待裁定问题。

```bash
pnpm exec vp test run tests/architecture/compiler/boundaries.test.ts tests/docs-drift.test.ts --maxWorkers=1 --testTimeout=30000
pnpm exec vp fmt --check docs/discussions/handoffs/TASK-130/development.md
git diff --check 81b2551 HEAD
```

第二轮开发复核结果为两项退回原因均已处理，三条 AC 的开发证据齐备。上面的串行门禁为 51/51，单跑 `pnpm exec vp test run packages/statechart-compiler/tests/runtime/replay-limits.test.ts --reporter=verbose` 为 16/16，`pnpm run test:packages` 的隔离消费、浏览器包和 MCP 进程等检查通过。请初审独立复审，不在开发棒核销。
