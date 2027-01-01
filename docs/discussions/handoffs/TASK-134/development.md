# TASK-134 开发交接

## 第一轮起点与范围

本轮由开发者 @codex 在 `7f96d2382cf42a5428c44c9b94b7a58f27342bd7` 上独立实施。已用 Backlog CLI 核对 TASK-134 的三项验收和 TASK-132 的三项核销。前置契约可校验根初态及槽位等声明。本轮关注给定事件序列实际到达的状态、终止与效果，应用裁决名称由宿主提供。

1. 允许宿主指定事件目标、启动与复位的效果约束。分开报告目标不符、意外终止、额外效果。
2. 先用合成单机记录初态正确却执行动作、复位回到预期状态却调用 write、守卫改道、正常决策的基线。检查结果能定位到失败处，验证时不读写真实宿主资源。
3. 区分静态检查、给定场景和未检路径。在动态机器手册明确输入、支持的效果与不支持的情况，不改语言语义。

## 验证计划

补契约、回放与动态装载的正反例，核对拒绝时旧版本及宿主回调。复核产物、类型、模块边界、文档与变更清单。开发完成后在本文件追加实测命令、验收映射、限制与下一棒复现方法，保留任务开放，由初审、隔离终审独立核验。

## 第一轮实施与验收证据

本轮保留了静态声明检查，增加可选的 `HostContract.scenarios`。不改变文法、生成器、回放 JSON、MCP 工具参数、规则专用加载器或真实 Actor 的转移语义。下文的源码路径相对 `packages/statechart-compiler/src/`，专项用例在 `packages/statechart-compiler/tests/runtime/host-scenarios.test.ts`。

### AC 1　把状态和效果分开检查

- `runtime/contracts/scenario.ts` 定义 `HostScenario`、`HostScenarioStep` 和 `HostExpectation`。通过原有的机器入口向根包与浏览器包导出。仅写 `contract.initial` 时沿用 TASK-132 的根初态引用检查。写入场景后，检查每次启动和每步结束时的实际稳定快照。事件名、状态候选和效果名全部取自模型与宿主。
- `runtime/machine/replay/admission.ts` 的 `admit` 供 validate、outline、Live 和机器 Store 共用。先做语言和静态检查。失败直接返回，成功后才在同一模型上回放各场景。真实绑定留在 `runtime/machine/live.ts` 的 `bindCandidate`，只在全部场景通过后读取。提交仍由 `runtime/rule-store.ts` 裁决。省略场景保持兼容，明确给出空场景集合会拒绝。
- `runtime/machine/replay/scenarios.ts` 的 `inspectMachine` 比较状态、完成情况和效果。三种错误分用 `host-protocol-target`、`host-protocol-status` 和 `host-protocol-effect`。每个场景在首个失败观察点停止，同步保留该点的独立诊断，再检查其他场景。消息写明场景、命令下标、步号和事件或推进时间。目标和正常结束指向实际根状态名，动作、raise 和 emit 按 IR 的源码偏移定位本次调用名。求值异常包含执行器给出的原因。
- `runtime/machine/replay/failure.ts` 统一处理原有回放错误与预算分类。非法场景、无效事件、缺绑定、无可运行初态和超限均以 `host-protocol-unchecked` 拒绝，按可用信息给出失败步号和原因。每次回放独立使用现有默认预算，不启动外部任务。未向静态契约模块添加执行器依赖。

### AC 2　实测误准入和修正

- 在改生产代码前运行专项。初次断言遗漏了复位也会重新执行 Ready 的 entry，按实际回放修正预期后，基线 1 例通过、4 例失败。仅检查 `initial: "Ready"` 和动作组时，两种变体都通过，轨迹均为 Ready → Accepted → Ready。加 `entry write` 后三步分别记录 `write`、`online:true, write`、`write`。只在复位边加 `/ write` 时三步分别为空、`online:true, write`、`write`。原实现未拒绝额外写入、守卫改道或提前终止，Live 和 Store 共读取 4 次回调组。
- 新专项 14/14。允许决策阶段执行 write，单独禁止启动或复位写入。同名动作分别写在 entry、复位边和前一状态的 exit，均命中实际调用位置。切换布尔守卫、输入上限或金额时只在不匹配的场景拒绝。终态名称仍正确时单独报状态错误。一次修改同时违反三个条件时保留三个错误。除零导致旧状态仍可见，实测只在第 1 步报告一次 Actor 异常，已消除开发期间额外报告第 2 步的问题。
- 补充反例中，`after 1ms / write` 与 `after 2ms [ruleset check] -> Done` 在同一次 `advanceMs: 2` 中先后触发，真实 Actor 先记录 write，再因规则除零终止。新增用例首次只得到状态错误。现在保留先前已发生的效果，额外报告实际 write 的位置，不拿错误快照中的旧值核对目标。
- `runtime/machine/lower.ts` 在原有排队位置选择真实动作或离线记录器。回放仍求值动作参数。离线 `fixture.ts` 记录实际执行的动作、信号、待决 Actor 生命周期与命名延迟，`trace.ts` 在虚拟时钟记录计时器安排和有效取消。普通模拟的 `calls` 和规则轨迹格式不变。专项覆盖收到内部事件后继续写入、计时触发、退出取消、默认守卫、立即路由、完整并行树和循环超限。
- 通过 Node 与浏览器入口分别安装两次正常版本，再分别提交启动写入、复位写入与提前终止。四条路径诊断一致，违约时真实绑定组读取、守卫调用和写入次数均为 0。版本保持 2、历史深度保持 1、当前对象不变。旧 Actor 仍可决策并复位，受控假宿主只在这次显式发送时记录一次守卫和一次写入。回滚恢复首版。
- `scripts/smoke-packages.mjs` 覆盖隔离声明消费正例与两个类型反例。浏览器产物检查沿用 `scripts/smoke-compiler.mjs` 的 `checkBrowser`，仅在原有机器 Store 场景内增加断言，保留原有无动态求值的打包环境。把同名终态改成普通状态后出现 `host-protocol-status`，版本仍为 1。

### AC 3　已覆盖范围和限制

- 使用方式见 `docs/LIVE-MACHINE.md` 的“在绑定前检查启动、决策与复位”，入口说明见 `packages/statechart-compiler/README.md`，职责见 `docs/ARCHITECTURE.md`。根初态、签名和能力清单是静态约束。场景只检查给定输入、守卫、事件与虚拟时间。允许目标为完整状态值列表，按结构相等判断。不推断选择了哪条边，例如忽略事件也可能保留允许的状态。每点默认要求 active，done 仅可在末点要求。
- `allowedEffects` 是名字白名单，省略不限，空数组一律禁止观察到的效果。次数、顺序、参数和宿主实现内部行为不在此保证内。守卫按纯查询处理，内部赋值与观察结束后的清理不计入。需要禁用模型中的赋值可用静态能力清单。需要确切调用顺序或规则值请用 `testStatechartSource`。
- 仅使用场景提供的纯数据，不能推断真实回调、其他载荷或事件次序、后续计时、异步调用完成或失败。场景中的宿主守卫只给布尔常量或沿用默认体，Actor 只给 `pending`。未实现其他任务的调用实例投递、动态守卫序列或编辑器接入。内部 `checkHostContract` 只处理静态部分，需要场景检查请从公开的 `validateStatechartSource` 等入口进入。

## 独立复现

仓库根使用 Node 26.15.0、pnpm 12.29.0、Vite+ 1.10.0、XState 6.0.0-beta.14。干净检出先用 `pnpm install --frozen-lockfile`，之后在 Bash 依次执行。下列命令保留原有时限。

```sh
export VP_RUN_CONCURRENCY_LIMIT=1 VITEST_MAX_WORKERS=1
pnpm run build:packages
pnpm exec tsc -p packages/statechart-compiler --noEmit
pnpm exec vp test run --maxWorkers=1 packages/statechart-compiler/tests/runtime/host-scenarios.test.ts --reporter=verbose
pnpm exec vp run audit:boundaries
pnpm exec vp test run --maxWorkers=1 packages/statechart-compiler/tests/runtime packages/statechart-compiler/tests/{agent-tools,live-machine,live-machine-differential,mcp-server,mcp-simulation,outline-contracts,simulate,structure}.test.ts apps/web/tests/emotion-playground.test.ts tests/architecture tests/workspace.test.ts tests/docs-drift.test.ts
pnpm run test:packages
pnpm exec vp check --deny-warnings packages/statechart-compiler/src/{browser,index,mcp/server,runtime/agent-tools,runtime/contracts/host,runtime/contracts/scenario,runtime/machine/index,runtime/machine/live,runtime/machine/lower}.ts packages/statechart-compiler/src/runtime/machine/replay/{admission,failure,fixture,index,request,scenarios,trace}.ts packages/statechart-compiler/tests/runtime/host-scenarios.test.ts scripts/smoke-{compiler,packages}.mjs packages/statechart-compiler/README.md docs/{ARCHITECTURE,LIVE-MACHINE}.md docs/discussions/handoffs/TASK-134/development.md .changeset/dark-worms-film.md
pnpm exec changeset status --since 7f96d23 --verbose
git diff --check 7f96d23
```

### 直接执行手册

以下命令把五段 TypeScript 顺序拼接，检查公开声明并禁止动态代码生成。实测新示例依次输出 `true false`、`host-protocol-effect`，原有启动、热更、回滚和规则示例继续通过。

````sh
(
  set -eu
  guide=$(mktemp packages/statechart-compiler/.host-scenarios-XXXXXX.mts)
  trap 'unlink "$guide"' EXIT
  awk '/^```ts$/{inside=1; next} /^```$/{inside=0} inside' docs/LIVE-MACHINE.md > "$guide"
  pnpm exec tsc --ignoreConfig --noEmit --module NodeNext --target ES2023 --strict --skipLibCheck "$guide"
  node --disallow-code-generation-from-strings "$guide"
)
````

### 对照真实 Actor 的结果

以下探针在两个实际构建入口分别用独立的内存计数器运行 XState Actor，再经四个公开入口检查相同模型。六个模型分别为正常、启动写入、仅 Yes 复位写入、仅 No 退出写入、Yes 提前终止、兜底改道。逐个改变守卫和布尔载荷。预期由实际状态、终止情况和启动及复位动作记录计算。实测 48 个实际轨迹，192 次入口判断完全一致，96 次拒绝。选中另一条分支时不会误报未走到的复位写入。

```sh
(
  cd packages/statechart-compiler
  node --disallow-code-generation-from-strings --input-type=module <<'JS'
import assert from "node:assert/strict"
import { createActor } from "xstate"
import * as browser from "@stateclause/compiler/browser"
import * as node from "@stateclause/compiler"
const base = `machine Trial {
  events { ASK(flag: boolean) AGAIN }
  actions { store }
  guards { gate }
  initial Open
  state Open {
    on ASK [guard gate and toBe(event.flag, true)] -> Yes / store
    on ASK -> No
  }
  state Yes { on AGAIN -> Open }
  state No { on AGAIN -> Open }
}`
const sources = [
  base,
  base.replace("state Open {", "state Open { entry store"),
  base.replace("state Yes { on AGAIN -> Open", "state Yes { on AGAIN -> Open / store"),
  base.replace("state No {", "state No { exit store"),
  base.replace("state Yes { on AGAIN -> Open }", "final Yes"),
  base.replace("on ASK -> No", "on ASK -> Yes"),
]
let attempts = 0, rejected = 0
for (const api of [node, browser]) for (const gate of [true, false]) for (const flag of [true, false]) {
  const ask = { type: "ASK", flag }, again = { type: "AGAIN" }
  const open = { allowedTargets: ["Open"], allowedEffects: [] }
  const target = gate && flag ? "Yes" : "No"
  const contract = { scenarios: [{
    initial: open, guards: { gate },
    steps: [{ event: ask, allowedTargets: [target] }, { event: again, ...open }],
  }] }
  for (const source of sources) {
    const calls = []
    const bindings = { guards: { gate: () => gate }, actions: { store: () => calls.push("store") } }
    const raw = await api.loadLiveMachine(source, bindings)
    assert(raw.ok, JSON.stringify(raw.diagnostics))
    const actor = createActor(raw.machine).start()
    const good = name => actor.getSnapshot().status === "active" && actor.getSnapshot().value === name
    const started = good("Open") && !calls.length
    actor.send(ask)
    const decided = good(target)
    calls.length = 0
    if (actor.getSnapshot().status === "active") actor.send(again)
    const expected = started && decided && good("Open") && !calls.length
    actor.stop()
    calls.length = 0
    const options = { contract, ...bindings }
    const results = [
      await api.validateStatechartSource(source, options),
      await api.outlineStatechartSource(source, options),
      await api.loadLiveMachine(source, options),
      await api.createLiveMachineStore(options).apply(source),
    ]
    for (const result of results) {
      assert.equal(result.ok, expected)
      assert.deepEqual(result.diagnostics, results[0].diagnostics)
      attempts++
      if (!result.ok) rejected++
    }
    assert.equal(calls.length, 0)
  }
}
console.log({ attempts, rejected })
JS
)
```

### 计时器回归复核

第一轮定向 19 文件 256/257，唯一失败是原有 `packages/statechart-compiler/tests/simulate.test.ts` 最后一例经过 6157 毫秒触发 5000 毫秒超时。单独执行下列第一条命令后 5/5，同例 1415 毫秒。加入默认守卫和启动路由测试后，第二次定向 19 文件 258/258。保留原断言和超时，未调整测试配置。

另把基线的虚拟时钟与当前构建用于同一台动态 Clock。临时副本只改 limits 导入路径，使用未修改的预算常量。四次均在 10,001 次回调预算下到达 B，在默认 10,000 限额下抛 Timer limit。交错顺序耗时 1255、1609、649、684 毫秒。该对照排除这条路径的行为差异，未做吞吐量结论。

```sh
pnpm exec vp test run --maxWorkers=1 packages/statechart-compiler/tests/simulate.test.ts --reporter=verbose
(
  set -eu
  cd packages/statechart-compiler
  old=$(mktemp .trace-before-XXXXXX.mts)
  trap 'unlink "$old"' EXIT
  git show 7f96d23:packages/statechart-compiler/src/runtime/machine/replay/trace.ts |
    sed 's#"./limits.js"#"./dist/runtime/machine/replay/limits.mjs"#' > "$old"
  node --disallow-code-generation-from-strings --input-type=module - "$old" <<'JS'
import assert from "node:assert/strict"
import { loadLiveMachine } from "@stateclause/compiler"
import { simulate as after } from "./dist/runtime/machine/replay/trace.mjs"
const { simulate: before } = await import("./" + process.argv[2])
const loaded = await loadLiveMachine(`machine Clock {
  initial A
  state A { after 1ms -> B after 2ms -> Cancelled }
  state B { after 1ms -> A }
  final Cancelled
}`)
assert(loaded.ok)
const fixture = () => loaded.machine
for (const run of [before, after, after, before]) {
  const start = performance.now()
  const steps = [{ advanceMs: 10001 }]
  assert.equal(run(fixture, undefined, steps, { maxTimers: 10001 }).trace.at(-1).state, "B")
  assert.throws(() => run(fixture, undefined, steps), /Timer limit/)
  console.log(run === before ? "before" : "after", Math.round(performance.now() - start))
}
JS
)
```

## 第一轮开发结论与下一棒

开发侧三项验收均有实测证据。最终追加同一步内计时写入与求值异常用例后，默认时限下专项 14/14，定向回归 19 文件 259/259。两轮定向复跑均未再出现前述计时器超时。四个包构建 7/7，编译器类型检查通过，隔离制品的运行、类型、浏览器打包、CLI、MCP、LSP 与缺件检查通过。定向 vp check 校对 24 个文件的格式和 19 个文件的静态规则，0 警告。模块边界粗筛 335 文件，0 新增、21 存量、0 过期。Changesets 按基线确认编译器 minor，私有扩展跟随 patch。已核对受管生成物无改动，差异检查通过。

本轮开发者自行复查新旧调用路径和分层，未再委派。本次没有待维护者裁定的产品或语言问题。初审可将上述探针的写入移至仅一条分支的复位边，把守卫从真改为假，核对实际到达的状态、诊断坐标和回调计数。也可把终止放在启动步骤，确认后续命令不会沿用已结束的快照。当前保持 In Progress，三项未勾选，交独立初审与隔离终审。整仓门禁由协调者另行安排。

## 第二轮开发 · 合并退回

协调者合并时在五个文件遇到冲突，将 TASK-134 退回开发处理。第一轮提交为 `c08d997`，待合入的 TASK-131 与 TASK-133 提交为 `9652ed6`，共用起点为 `7f96d23`。本轮保留各项原记录，检查双入口的导出路径、准入与只读分析边界、Live 规则观察时机、包说明和浏览器制品验证。计划用同一份带规则的源码，在静态分析成功且复位额外写入的情况下核对四个准入入口，再对保留版本启动真实 Actor，确认离线检查没有产生规则观察或宿主动作。

### 五处冲突与复查

- `packages/statechart-compiler/src/index.ts` 和 `src/browser.ts` 保留 `analyzeStatechartSource`、`AnalysisSourceReport`、只读视图与 `LiveRuleTrace`。两个入口的 validate、outline、Live 和机器 Store 统一经 `runtime/machine/index.ts` 转到 `runtime/machine/replay/admission.ts`。已检查两份构建声明中四个函数的来源。
- `packages/statechart-compiler/src/runtime/agent-tools.ts` 保留完整的只读分析函数和静态报告生成函数。若同时保留直接调用 `parseAndValidateDocument` 的旧 outline 包装，合法源码上的复位写入会绕过场景限制。合并后分析独立运行，四个准入入口共用同一检查。
- `packages/statechart-compiler/README.md` 同时说明离线场景和 Live 观察。在自动合并的 `runtime/machine/live.ts` 中复查 `bindCandidate`，确认先返回校验错误，通过后才读取 `onRuleTrace` 并将观察器附在新机器上。离线回放用 `fixture.ts` 自己的规则记录器，不接收这个回调。
- `scripts/smoke-compiler.mjs` 沿用原有 `checkBrowser` 隔离构建。文件原有 567 行，本轮净增 5 行。复用相同源码、公开包入口、观察器和 Store，测的是同一份浏览器制品里三个 API 的组合。若单独构建或分开记录，将看不到离线装载错误地多发一条真实观察的情况。额外行为覆盖放在独立测试，制品脚本只保留原有正例及同名终态改普通状态的反例。
- 新增 `packages/statechart-compiler/tests/runtime/host-admission.test.ts`。Node 和浏览器各一例。给已能通过的 Gate 仅在 Accepted 的 RESET 边追加 `/ write`。分析成功，版本为 1，冻结视图中的动作可以按偏移切回 `write`。四个入口均在同一行报告 `host-protocol-effect`。只有安装首版读取过一次观察器，检查期间写入与观察均为零。使用保留的首版真实 Actor 发送 CHECK 与 RESET，只写入一次，启动、决策、复位共三条 committed，均属于这一 Actor 和版本 1，决策命中 `small#0`。再次分析候选的报告相同。

### 第二轮复现与结果

在合并后的工作树从根目录运行第一轮“独立复现”中的构建、类型、单 worker 定向回归、边界、隔离制品、手册和真实 Actor 探针。另可用下列命令单独复查联合行为和本轮范围。差异命令以合入的 `9652ed6` 为参照。

```sh
export VP_RUN_CONCURRENCY_LIMIT=1 VITEST_MAX_WORKERS=1
pnpm exec vp test run --maxWorkers=1 packages/statechart-compiler/tests/runtime/host-admission.test.ts --reporter=verbose
pnpm exec vp check --deny-warnings packages/statechart-compiler/src/{browser,index,mcp/server,runtime/agent-tools,runtime/contracts/host,runtime/contracts/scenario,runtime/machine/index,runtime/machine/live,runtime/machine/lower}.ts packages/statechart-compiler/src/runtime/machine/replay/{admission,failure,fixture,index,request,scenarios,trace}.ts packages/statechart-compiler/tests/runtime/host-scenarios.test.ts scripts/smoke-{compiler,packages}.mjs packages/statechart-compiler/README.md docs/{ARCHITECTURE,LIVE-MACHINE}.md docs/discussions/handoffs/TASK-134/development.md .changeset/dark-worms-film.md packages/statechart-compiler/tests/runtime/host-admission.test.ts
git ls-files -u
git diff --check 9652ed6
git diff --stat 9652ed6 -- docs/discussions/handoffs/TASK-{129,131,133} backlog/tasks/task-{129,131,133}*
```

包构建 7/7，编译器 `tsc --noEmit` 通过。联合专项 2/2，定向回归 23 文件 283/283，使用默认时限。边界检查 341 文件、0 新增、21 存量、0 过期。隔离制品的运行、类型、浏览器、CLI、MCP、LSP 及缺件检查通过。浏览器脚本同时核对只读分析，显式纯计算和真实 Actor 各两条观察，候选同名普通状态触发 `host-protocol-status` 后版本仍为 1。定向 vp check 检查 25 文件格式和 20 文件静态规则，0 警告。运行 `pnpm exec changeset status --since 9652ed6 --verbose` 显示三个变更条目共同给编译器 minor，私有扩展跟随 patch。

合并后手册共七段 TypeScript，顺序拼接后类型检查、禁动态代码生成执行均通过。规则示例输出 computed 和 committed，均命中 `allowed#0`。复位示例输出 `true false` 和 `host-protocol-effect`。再次用两个构建入口实测 48 条真实 Actor 轨迹，四入口合计 192 次判断一致，其中 96 次拒绝。未合并的索引条目、差异检查错误和对 TASK-129、131、133 交接及任务记录的额外改动均为零。

第二轮开发完成，第一轮列出的验收范围与限制仍适用，无需退回前置任务。下一棒可独立运行联合用例，比较分析视图的动作偏移、四入口报告位置、观察器读取次数和旧机器的观察记录。删除候选新增的写入后，场景应通过。原任务仍为 In Progress，三项未勾选。整仓门禁继续由协调者安排。
