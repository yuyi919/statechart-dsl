# TASK-130 隔离终审

**PASS，允许核销 AC 1、2、3。没有 DoD 条目。** 终审未修改看板，CLI 回读仍为 In Progress，三项未勾选。

## 审查范围与前两轮

独立终审者在新工作树从 `0274ac76ffd27260f118f3d8dbff62b561a9411d` 开始，以开发基线 `e67a713` 比较。已逐段读完 `docs/discussions/handoffs/TASK-130/development.md` 和 `docs/discussions/handoffs/TASK-130/review.md`，包括第一轮打回、原始探针、返工和复审。确认 `d5ee548` 首轮实现、`81b2551` 打回、`6f4e2ab` 补正和 `17e26e4` 复审均在候选中。相对补正提交，回放目录和 `rule-evaluator.ts` 没有差异。

第一轮两处阻塞均已消除。重跑初审启动模型，机器预算 1 时得到机器工作量 2/1，5,000 和 10,000 时都得到内部迭代 10,001/10,000，三次均在启动步 0，无诊断和快照。初审定时探针两档均在第 2 步失败，保留两个 Idle。开发脚本已分开索引和调用，原文可执行，写完本记录后文档门禁 9/9 通过。

## 逐项裁定

以下实现路径相对 `packages/statechart-compiler/src/runtime/`。

- **AC 1 通过。** `machine/replay/request.ts` 先检查 UTF-16 长度与命令总数，预检不回显输入。命令过多给出首条越界位置，源码超长省略步号。`trace.ts` 累计实际触发的计时回调，跳过已取消项。`fixture.ts` 对选中转移、动作和宿主守卫计数，表达式沿 `machine/expressions.ts` 和 `rule-evaluator.ts` 共享预算。五类超限都保留 `step-limit`、类别和数值，运行中只保留此前完整快照。另查锁定的 XState 6.0.0-beta.14 在宏步内先执行 `iterationCount++`，再比较上限。`machine/replay/index.ts` 单列 `xstate-iterations`，按各自计数报告真实耗尽原因。
- **AC 2 通过。** 两工具共用请求范围。两项执行预算默认各 10,000、可取 1 至 100,000。复跑非法类型、非有限数、非整数及越界值，检查字段名和 `invalid-arguments`。额外用满 10,000 条命令，机器、表达式各自在 100,000 的边界可成功，越界分别在第 9,091、7,143 步报告 100,001/100,000。提高两项预算仍拒收第 10,001 条命令。计时回调与命令各自累计，极小机器预算不妨碍一次合法计时转移。
- **AC 3 通过。** 同一 120 个 CHECK 的单臂对照完成，41 臂的第 61 步默认失败。19,919 在第 120 步中断，19,920 完成。开发记录的四组脚本在根入口、browser 和真实 MCP stdio 间逐份比较报告，模拟、断言均得到 61 和 121 个快照。`fixture.ts` 在 Actor 外记录首个耗尽，`trace.ts` 在每次回调后和提交快照前检查。原生恢复、待决调用的错误出口及兜底分支都未吞掉超限。普通 Live 仍沿用原异常类型。

## 隔离复现

在根目录按锁文件安装，使用 Node 26.15.0、pnpm 12.29.0、Vite+ 1.10.0 和 Bash。下列六批测试与 TASK-132 共用同一候选，依次为 74、115、54、60、101、61 项，合计 27 文件 465/465，不跨任务重复计数。构建 7/7，类型通过，边界 0 新增、21 存量、0 过期。两项涉及的源码、测试、脚本和交接文档定向 `vp check` 通过，变更记录包含本项编译器 minor，受控生成物无差异。

```bash
pnpm --silent dlx backlog.md@1.57.4 task view TASK-130 --plain
export VP_RUN_CONCURRENCY_LIMIT=1 VITEST_MAX_WORKERS=1
pnpm run build:packages
pnpm exec vp run audit:boundaries
pnpm exec tsc -p packages/statechart-compiler/tsconfig.json --noEmit
pnpm exec vp test run packages/statechart-compiler/tests/{runtime/replay-limits,source-replay,simulate,mcp-simulation,browser-runtime}.test.ts --maxWorkers=1
pnpm exec vp test run packages/statechart-compiler/tests/{runtime/host-contract,runtime/host-slots,live-machine,operation-contract,outline-contracts,agent-tools,live-machine-differential}.test.ts --maxWorkers=1
pnpm exec vp test run packages/statechart-compiler/tests/{builtin-guard,numeric-live}.test.ts --maxWorkers=1 --reporter=verbose
pnpm exec vp test run packages/statechart-compiler/tests/{emit-pkg,guides,symbol-editor}.test.ts --maxWorkers=1 --reporter=verbose
pnpm exec vp test run packages/statechart-compiler/tests/{diagnostic-codes,structure,lsp/guard-comparison,error-runtime,numeric-facts,rule-differential}.test.ts apps/web/tests/emotion-playground.test.ts --maxWorkers=1
pnpm exec vp test run tests/architecture tests/workspace.test.ts tests/docs-drift.test.ts --maxWorkers=1
pnpm exec changeset status --since e67a713 --verbose
git diff --check e67a713 HEAD
set -e
for doc in docs/discussions/handoffs/TASK-130/{development,review}.md; do
  echo "$doc"
  awk '/^node .*--input-type=module <<.JS./ {run=1} run {print} /^JS$/ {run=0}' "$doc" | bash -e
done
```

独立上界探针可在构建后直接运行。两组合法输入各有 10,001 个快照，越界轨迹长度等于失败步号，最后一项确认预检拒绝。

```bash
node --disallow-code-generation-from-strings --input-type=module <<'JS'
import assert from "node:assert/strict"
import * as api from "./packages/statechart-compiler/dist/browser.mjs"
const steps = Array.from({length:10000},()=>({event:{type:"GO",n:7}}))
const run = (source, opts) => api.simulateStatechartSource({source,steps,...opts})
const batch = n => "machine Batch { events { GO(n: number) } actions { act } initial A state A { on GO / " + Array(n).fill("act").join(", ") + " } }"
const check = n => "machine Rules { events { GO(n: number) } ruleset permit(event: GO) -> boolean { "+ Array.from({length:n},(_, i) => "| event.n == " + i + " => false").join(" ") + " | _ => true } initial A state A { on GO [ruleset permit(event)] -> A } }"
const options = {maxMachineSteps:100000, maxExpressionSteps:100000}
for (const [source, kind, step] of [[batch(9)], [batch(10),"machine-steps",9091], [check(2)], [check(3),"expression-steps",7143]]) {
  const r = await run(source,options)
  console.log(r.trace.length,r.error?.limit)
  if (!kind) {assert.equal(r.ok,true);assert.equal(r.trace.length,10001)}
  else {assert.equal(r.error.step,step);assert.equal(r.trace.length,step);assert.deepEqual(r.error.limit,{kind,used:100001,max:100000})}
}
const excessive = await api.simulateStatechartSource({source:batch(1), steps:[...steps,steps[0]],...options})
assert.deepEqual(excessive.error.limit,{kind:"commands",used:10001,max:10000})
assert.equal(excessive.error.step,10001)
assert(!excessive.replay)
console.log("5/5")
JS
```

另将 12 个 `simulate_sc` 请求按顺序写入同一 MCP 进程。与根入口、browser、文本 JSON 和结构化响应逐项比较，12/12 通过。可用开发脚本的 JSON-RPC 封装，按 id 匹配各行，输入如下。

- 单终态源码尾部补空格到 131,073 和 131,072。两条推进命令配 `maxSteps: 1`。A 每 1ms 进入 B，B 超时 1ms 返回 A，推进 1 再推进 2，`maxSteps: 2`。四例分别验证长度越界、合法边界、命令预检和第 2 步回调 3/2。
- `on GO [guard deny or guard allow] -> B` 后加无条件兜底。依次给 false、true，机器预算 1、2 时得到 2/1、3/2，预算 3 时成功。将首个守卫改为 true，预算 2 即成功。另把表达式预算改为 100,001，返回参数错误。
- 两状态每 1ms 互转，首次转移动作 `log(4), log(5)`，推进 4ms，命令与表达式预算各 1，先报表达式 2/1。将初审并行模型改为 Idle 经 1ms 进入循环并推进 2ms，机器预算 100,000 和 1 分别触发内部迭代和机器工作量。三次只保留初始快照。

真实浏览器补验使用 Chromium 156 无头模式。以 `vite-plus` 的 `build` 将 `packages/statechart-compiler/dist/browser.mjs` 内存打成 IIFE，关闭配置读取与写盘。仅用本地 HTTP 加载脚本，在 `script-src 'self'` 下运行开发记录中两个工具对应的四组请求，回传结果与 Node 报告按 JSON 深比较，4/4 一致。第一次用命令行转储页面未取得异步结果，改在脚本完成时回传数据后复验通过。

## 汇合与门禁

- TASK-129 的解析提示、守卫修复、结构报告、生成包及资源回收与 TASK-132 的准入变更已一同运行。MCP 仍只转接离线请求，宿主契约未引入回放依赖。根入口和 browser 都从机器入口转出 `SimulationLimit`。规则求值器只增加预算通知，既有大文件没有接管回放裁决。未再次委派。
- 旧汇合 `e34df34` 的 1,899/1,908 中，唯一断言失败为本任务第一轮脚本中的错误链接。其余八例均为计时超限，分别在 symbol-editor、emit-pkg、guides 各两例，live-machine-differential、numeric-live 各一例。上述批次按原时限全部通过，未更改这些用例和门禁。numeric-live 三次 CLI 启动的计时波动沿用 DRAFT-34，单 worker 复验通过，待裁定是否按输入拆分或调整局部预算。没有发现本任务的新待裁定项。
- 本棒不代替整仓 `pnpm run verify` 和全量打包门禁。协调者按最终候选另核实，合入交接文档后继续跑 `tests/docs-drift.test.ts`。本裁定仅适用于上述回放实现与相同的集成行为。
