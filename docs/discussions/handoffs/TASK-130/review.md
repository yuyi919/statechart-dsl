# TASK-130 初审 · 回放限制与工作预算

## 第零轮 OPEN

独立初审者从 `e67a713` 起步。仓库根运行 `pnpm --silent dlx backlog.md@1.57.4 task view TASK-130 --plain`，确认任务为 To Do，验收项均未勾选。本轮只确定核验方法，尚未收到候选提交，也未运行实现测试。

## 独立验收计划

1. AC1 分开构造超长源码、过多命令、单次推进触发密集定时器、机器内部循环和大量表达式。用临界值与越界值对照，核对原错误分类、结构化类别、用量和上限。对发生在执行期的失败核对步骤编号和此前轨迹，预检失败不应虚构执行步骤。
2. AC2 以省略预算为对照，分别传负值、小数、非有限数和超出允许上界的值。确认可诊断。单独增加机器或表达式预算，再触发另一项及命令上限，检查限制是否独立。
3. AC3 同样的 120 个事件分别用 1 臂和 41 臂 first 回放，核对任务描述的第 61 步失败。仅提高 maxSteps 应仍失败，单独提高表达式预算应完成 120 步。将失败放进有错误处理的策略，比较进程内、浏览器和 MCP 的结构化结果与轨迹。

沿 `packages/statechart-compiler/src/runtime/machine/replay/` 的 request、limits、fixture 追到宿主出口，对照 `docs/MCP.md`。若必须解析文案才能识别限制、预算间相互放宽、策略吞掉耗尽错误或任一端丢失成功前缀，退回开发棒。

## 交接

收到候选后，初审者先读同目录 `development.md`，核对实际起点和完整差异，独立复测后在此追加命令、结果与逐项结论。若开发记录无法定位输入、入口或复现结果，退回开发棒补齐。终审者应从两份记录核实候选版本并重跑以上反例。

## 第一轮独立初审 · RETURN 开发棒（2/3）

基线 `e67a713`，开发提交 `d5ee548`，实测集成候选 `72a41a3fdd16dd2fdd280b0e0fc60824a0da412b`。已读同目录 `development.md` 第一轮全文，回读任务为 In Progress，三项未勾选。核对本项完整实现差异、公开入口、MCP 适配、测试与手册。

- AC1 未通过。新增用例覆盖五类耗尽，通常路径中的上限、尝试用量、步号和成功前缀符合预期。并行区域完成后重入时，内部微步上限与机器工作量混用，详见下方反例。
- AC2 通过。两项预算均按请求初始化，取值范围、非法值和默认值测试通过。额外机器工作量不放宽表达式预算，反向也成立。命令数和定时回调仍各受 maxSteps 限制。
- AC3 通过。实跑开发文档的 41 臂脚本，模拟、断言两组均为默认失败 61 个快照，19,920 成功 121 个快照。Node、browser 构建入口和 MCP 标准输入输出逐份一致。核查 rule-evaluator 的预算复制、fixture 的首错记录和 trace 的回调后及快照前检查。新增恢复测试与内部事件循环测试通过。

### 阻塞一 · 机器用量误报

在仓库根构建后执行以下最小反例。

```sh
node --input-type=module <<'JS'
import { simulateStatechartSource as run } from "./packages/statechart-compiler/dist/index.mjs"
for (const maxMachineSteps of [1, 5000, 10000]) {
  const source = "machine P { initial A parallel A { region First { initial Done final Done } region Second { initial Done final Done } onDone -> A reenter } }"
  const r = await run({ source, steps: [], maxMachineSteps })
  console.log(r.error, r.diagnostics.slice(0, 1))
}
JS
```

三个请求均无语言诊断，均在启动步 0 返回 step-limit。上限 1 正确得到 machine-steps 的 2/1。上限 5,000 和 10,000 均得到 machine-steps 的 10,001/10,000，消息为 XState E16。前者显然不可能已尝试 10,001 次机器工作，宿主无法按类别判断实际耗尽的资源。

相对 `packages/statechart-compiler/src/runtime/machine/replay/`，`fixture.ts:69` 将内部防循环阈值至少设为 10,000，`index.ts:154–155` 直接将 InfiniteTransitionError 的迭代上限映射成机器工作量。XState 内部循环会处理区域完成事件和稳定检查，手册列出的机器计数只含选中转移、动作和守卫。请让两种计量在结构化结果中可辨认，保留防循环保护及小预算定时器行为。补回归测试并同步字段说明。复审应检查 5,000 与默认两档都能准确归因，不能仅将上限替换成请求值。

### 阻塞二 · 文档门禁可重复失败

以下命令从仓库根用 Bash 执行。

```bash
pnpm run build:packages
pnpm exec vp run audit:boundaries
pnpm exec vp test run packages/statechart-compiler/tests/{runtime/replay-limits,source-replay,simulate,mcp-simulation,live-machine-differential,live-machine,browser-runtime,rule-differential,error-runtime,numeric-facts}.test.ts tests/architecture tests/workspace.test.ts tests/docs-drift.test.ts
pnpm exec vp test run tests/architecture/compiler/boundaries.test.ts tests/docs-drift.test.ts --maxWorkers=1 --testTimeout=30000
git diff --check e67a713 HEAD
```

构建 7/7，边界粗筛 0 新增、21 存量、0 过期，差异检查通过。首轮 178/180，编译器边界用例超时，文档相对链接用例失败。串行复跑 50/51，边界用例通过，文档仍报 `development.md has broken link -> args`。原因是 `tests/docs-drift.test.ts:41–56` 扫描了开发记录第 97、98 行代码块中的动态索引调用。请先将两处函数分别赋给局部变量再调用，保留可执行脚本，完成交接文档后重跑门禁并更新结果。无需放宽仓库检查。

本轮未启动真实浏览器、未复跑全仓 verify。上述两项均须补正后复审，不作暂缓。

## 第二轮独立复审 · PASS（3/3）

已重读同目录 `development.md` 两轮和本记录第一轮 RETURN。原基线 `e67a713`，返工起点 `81b2551`，返工交接 `6f4e2ab`，实测集成候选 `b54a035c7ac4d51c7c28fc7c8f9f76ac37840da8`。检查返工差异、手册和新测试，集成后的回放实现与返工提交一致。

- AC1 通过，第一项打回已解决。重跑上轮启动反例。机器上限 1 返回 machine-steps 2/1，5,000 和 10,000 均返回 xstate-iterations 10,001/10,000，均在第 0 步，无模型诊断。相对 `packages/statechart-compiler/src/runtime/machine/replay/`，fixture.ts 使用 limits.ts 单列的固定内部上限，index.ts 按 InfiniteTransitionError 单独归类。锁定的 XState 先递增再比较，首次超额用量正确。原五类限制、步号与轨迹前缀测试通过。
- AC2 通过。小预算单次定时转移成功，提高两档工作预算仍保留按宏步的防循环保护。请求范围、非法值、定时累计与有限批次回归通过，工具说明已同步。
- AC3 通过。开发记录的 41 臂脚本修改调用方式后可执行，根入口、browser 与真实 MCP 进程的模拟和断言均为默认失败 61 个快照、提高至 19,920 后成功 121 个快照。策略恢复和首错保留测试通过。

### 仓库根复测

```bash
export VP_RUN_CONCURRENCY_LIMIT=1 VITEST_MAX_WORKERS=1
pnpm run build:packages
pnpm exec vp run audit:boundaries
pnpm exec vp test run packages/statechart-compiler/tests/{runtime/replay-limits,source-replay,simulate,mcp-simulation,browser-runtime}.test.ts --maxWorkers=1
pnpm exec vp test run tests/architecture/compiler/boundaries.test.ts tests/docs-drift.test.ts --maxWorkers=1 --testTimeout=30000
git diff --check 81b2551 HEAD
```

构建 7/7，边界粗筛新增 0、存量 21、过期 0，专项 74/74，文档与边界 51/51，差异检查通过。第二项打回已解决，文档检查器未改动，开发记录的动态索引与函数调用已分开。

另用定时器进入重入模型，在第 2 步核实两类错误及前两个成功快照。实跑两档均符合断言。

```sh
node --input-type=module <<'JS'
import assert from "node:assert/strict"
import {simulateStatechartSource as run} from "./packages/statechart-compiler/dist/browser.mjs"
const source = "machine P { initial Idle state Idle { after 2ms -> A } parallel A { region First { initial Done final Done } region Second { initial Done final Done } onDone -> A reenter } }"
const steps = [{advanceMs:1},{advanceMs:1}]
for (const maxMachineSteps of [100000,1]) {
  const r = await run({source,steps,maxMachineSteps,maxSteps:2})
  assert.equal(r.error.code,"step-limit")
  assert.equal(r.error.step,2)
  assert.deepEqual(r.trace,Array(2).fill({state:"Idle",calls:[]}))
  assert.deepEqual(r.error.limit,maxMachineSteps===1 ? {kind:"machine-steps",used:2,max:1} : {kind:"xstate-iterations",used:10001,max:10000})
  console.log(r.error.limit)
}
JS
```

本轮用 Node 加载 browser 制品，未启动真实浏览器，未执行整仓门禁。无新增待裁定事项。终审请在隔离构建后重放上轮启动反例、本轮定时探针和开发记录的 41 臂对照，交接材料写完后再检查文档链接。
