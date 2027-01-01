# TASK-140 · 开发记录

## 第一轮 · 研究范围与计划

实施人 @codex，起点 `9c05682e0cb5ffcab4cbf726c8056ffacacbff56`。依赖 TASK-128 已完成，复用 TASK-37 对照。任务限于锁定版本的实验和宿主建议。保留现行的 Store 安装与回滚职责，不改 DSL、编译器、Actor 生命周期或恢复契约。

1. **AC1** 用同名同状态的旧数字和新字符串复测无版本、显式版本、路径失效与迁移。追加版本号相同、转换遗漏和身份不符的反例，区分接受快照与通过宿主校验。核实真实 Store 的发布序号。
2. **AC2** 在取下一条消息前对比裸快照和完整 Durable 检查点，观察在途写入恢复时的请求、实际写入及去重键，列明未经验证的进程和存储故障。
3. **AC3** 以可复跑的支持矩阵标出适用边界、失败后的处理和重新裁定条件。实验限定在 `experiments/xstate-v6/probes/`，单独跑严格类型、专项正反例、全部探针和隔离实验检查，根目录核验格式、结构和关联测试。

## 第一轮 · 结论与证据

交付[支持矩阵](../../../../experiments/xstate-v6/probes/recovery.md)和[七项独立探针](../../../../experiments/xstate-v6/probes/snapshot-recovery.test.ts)。新文件由隔离工作区既有的 `check:probes` 自动收集，无需修改脚本。以下为同进程 JSON 往返的实测，使用合成数据。

- **AC1** 首先复跑 [TASK-128 的恢复用例](../../../../experiments/xstate-v6/probes/restore.test.ts)。无版本时恢复保留数字 7，显式跨版失败，迁移为字符串 `"7"` 成功。新探针前三项进一步区分缺少模型标记、模型名不符、同版漂移、遗漏转换和非法状态路径。仅配置 `schemas.context` 时，原样返回的 `migrate` 得到 active，保存后带新版本却仍含旧数字。显式 `snapshotSchema` 校验拒绝它。`machineVersions` 配合两份 Effect Schema 可在启动前分别拦下损坏的旧数据和不满足目标约束的空串。
- **AC2** 复跑 [TASK-37 的 #5892 对照](../../../../experiments/xstate-v6/probes/runtime.test.ts)。新探针第 4 项用启动即完成的子机，排除 GO 和计时影响。给裸快照补回正确序号、或取信后才保存，重载都得到 working 和 EMPTY。取信前的完整检查点使父机推进到 done，换错执行 ID 同样能推进。后三项把中断点固定在写入前、写入后未回包，均重发一次。接收方保留业务键与收据时写入 1 次，关闭去重时写入 2 次。paid 保存后再恢复没有第三次请求。
- **AC3** 矩阵列出发布、模型与执行身份，以及各自可证明的范围。建议同一业务操作沿用幂等键，原子保存检查点和执行归属。不能确定历史版本、在途操作或写入结果时隔离对账。该研究不引入模型版本语法、迁移服务、自动切换 Actor 或恰好一次保证。

早期试跑的最简 Durable 适配器仅提供 `executeAction` 和 `waitForEvent`，启动子机报 `runtime.spawnActor is not a function`。正式探针按 TASK-37 提供 `enqueueRootEvent`。同步例遇到批次外投递立即失败，异步例由宿主接收并断言只有一条完成消息。替身中的 STOP 只用于中止旧任务，恢复用的是 STOP 之前的检查点。未强杀进程，未验证远程子任务、磁盘故障、竞争写入或真实事务。重新讨论可靠恢复的条件见矩阵末节。

## 第一轮 · 独立复验

从仓库根目录运行。Linux，Node 26.15.0、pnpm 12.29.0、Vite+ 1.10.0。实验锁定 TypeScript 7.1.2、XState 6.0.0-beta.14、@xstate/effect 1.0.0-beta.6、Effect 4.2.1。已有缓存时两次安装都可加 `--offline`。

```sh
pnpm install --frozen-lockfile
pnpm exec vp run --concurrency-limit 1 '@stateclause/compiler#build:unit'
(
  cd experiments/xstate-v6
  pnpm install --frozen-lockfile
  pnpm exec tsc --noEmit -p probes
  node --test --test-timeout=15000 probes/snapshot-recovery.test.ts probes/restore.test.ts
  node --test --test-timeout=15000 --test-name-pattern='#5892' probes/runtime.test.ts
  node --conditions=development --test --test-timeout=15000 probes/snapshot-recovery.test.ts
  pnpm run check
)
```

编译器构建 4/4。实验严格类型通过，恢复专项 12/12 和 2/2，development 分支新增 7/7。独立运行 `pnpm run check:probes` 通过 27/27。完整实验 `pnpm run check` 通过 3 个 IR、22 个轨迹、27 个探针，两套绑定的类型与隔离安装均通过。

### 编译产物上的 Live 对照

从仓库根目录执行下段。只由宿主显式调用 `restoreActor` 的实例尝试复用旧数据。预期输出 `[ 1, 2, 3 ] [ 7, 'text', 7 ]`。新 Store 首次安装第 2 份源码的发布号仍为 1，无法据此选择上下文解码方式。

```sh
(
  cd packages/statechart-compiler
  node --input-type=module <<'JS'
import assert from "node:assert/strict"
import { createLiveMachineStore } from "@stateclause/compiler/browser"
import { createActor } from "xstate"
import { restoreActor } from "xstate/persist"

const store = createLiveMachineStore()
const first = 'machine Policy { context { n: number = 7 } initial Waiting state Waiting }'
const second = first.replace("number = 7", 'string = "text"')
const one = await store.apply(first)
assert.ok(one.ok, JSON.stringify(one.diagnostics))
const running = createActor(one.machine).start()
const raw = JSON.parse(JSON.stringify(running.getPersistedSnapshot()))
assert.equal(raw.machine, undefined)
const two = await store.apply(second)
assert.ok(two.ok, JSON.stringify(two.diagnostics))
assert.equal(two.machine.id, "Policy")
assert.equal(two.machine.version, undefined)
const fresh = createActor(two.machine).start()
const restored = restoreActor(two.machine, raw).start()
const actors = [running, fresh, restored]
try {
  assert.deepEqual(actors.map(a => a.getSnapshot().context.n), [7, "text", 7])
  assert.equal(store.rollback(), one.bundle)
  assert.deepEqual([store.getCurrent().version, store.snapshot().version], [1, 2])
  const again = await store.apply(second)
  assert.ok(again.ok)
  assert.equal(again.bundle.version, 3)
  assert.deepEqual(actors.map(a => a.getSnapshot().status), ["active", "active", "active"])
  assert.ok([one, two, again].every(v => v.machine.version === undefined))
  const other = await createLiveMachineStore().apply(second)
  assert.ok(other.ok)
  assert.equal(other.bundle.version, 1)
  const values = actors.map(a => a.getSnapshot().context.n)
  assert.deepEqual(values, [7, "text", 7])
  console.log([one.bundle.version, two.bundle.version, again.bundle.version], values)
} finally {
  for (const actor of actors) actor.stop()
}
JS
)
```

### 仓库回归与后续核对

```sh
pnpm exec vp run audit:boundaries
pnpm exec vp test run --maxWorkers=1 tests/architecture tests/workspace.test.ts tests/docs-drift.test.ts packages/statechart-compiler/tests/live-machine.test.ts packages/statechart-compiler/tests/runtime/rollback.test.ts packages/statechart-compiler/tests/runtime/live-rule-trace.test.ts
pnpm exec vp fmt --check experiments/xstate-v6/probes/README.md experiments/xstate-v6/probes/recovery.md experiments/xstate-v6/probes/snapshot-recovery.test.ts docs/discussions/handoffs/TASK-140/development.md
node scripts/check-generated.mjs
git diff --check
```

6 个文件共 87 项通过。结构粗筛 0 新增、21 已知、0 过期。实验不在生产源码扫描根内，另手查新增 TS 仅用 Node、Effect 与 XState 的公开入口，未跨工作区引入源码。格式、生成物与差异检查通过。整仓 `pnpm run verify` 由协调者排队执行，本轮未执行。

初审请重点对照第 4 项里取信前后两份完整检查点，再对照三种中断条件下的写入和收据，核实支持矩阵没有把观察提升为生产保证。未发现需要另行登记的范围外裁定项。任务保持 In Progress，留待独立复核后核销。

## 第二轮 · 合并同名探针并组合验证

协调者将首轮开发提交 `a972490` 与已通过初审的 TASK-137 候选 `8c5eaeb` 合并时，两边新增的 `experiments/xstate-v6/probes/recovery.test.ts` 路径冲突，退回开发棒处理。此时 [TASK-140 初审](review.md)仍处于 OPEN，第一轮研究结论和结果保留。

按 [TASK-137 的初审记录](../TASK-137/review.md)保留其原文件名及既有命令。本项首轮的同名探针完整移至 `experiments/xstate-v6/probes/snapshot-recovery.test.ts`，同步更新矩阵和上文复验路径。与两份原提交按字节比较，再分别运行两个专项、组合检查及宿主回归。

合并提交 `fc6e9c5`。在仓库根目录按首轮准备依赖与编译器后，可按以下命令核实两份原文件、交接记录和组合结果。

```sh
test "$(git rev-parse a972490:experiments/xstate-v6/probes/recovery.test.ts)" = "$(git rev-parse fc6e9c5:experiments/xstate-v6/probes/snapshot-recovery.test.ts)"
git diff --exit-code 8c5eaeb fc6e9c5 -- docs/discussions/handoffs/TASK-137 docs/discussions/handoffs/TASK-140/review.md docs/discussions/handoffs/TASK-143 experiments/xstate-v6/probes/recovery.test.ts experiments/xstate-v6/probes/effect-recovery.test.ts
(
  cd experiments/xstate-v6
  pnpm run check
  node --test --test-timeout=15000 probes/snapshot-recovery.test.ts probes/restore.test.ts
  node --test --test-timeout=15000 --test-name-pattern='#5892' probes/runtime.test.ts
  node --test --test-timeout=15000 --test-name-pattern='terminal cause: action$' probes/recovery.test.ts
  node --conditions=development --test --test-concurrency=1 --test-timeout=15000 probes/orchestration.test.ts probes/recovery.test.ts probes/effect-recovery.test.ts probes/snapshot-recovery.test.ts
)
pnpm exec vp test run --maxWorkers=1 tests/architecture tests/workspace.test.ts tests/docs-drift.test.ts packages/statechart-compiler/tests/live-machine.test.ts packages/statechart-compiler/tests/runtime/rollback.test.ts packages/statechart-compiler/tests/runtime/live-rule-trace.test.ts packages/statechart-compiler/tests/runtime/replay-limits.test.ts packages/statechart-compiler/tests/live-machine-differential.test.ts packages/statechart-compiler/tests/invoke.test.ts
```

本项的 12 个快照与恢复用例、2 个 #5892 对照均通过，TASK-137 的排队动作单例通过。开发条件下两组新增探针和原编排用例合计 32/32。首轮 Live 脚本仍输出 `[ 1, 2, 3 ] [ 7, 'text', 7 ]`。两份探针内容与各自原提交一致，其他角色的交接记录相对 `8c5eaeb` 无差异。

组合后的完整实验通过 3/3 个 IR、22/22 个轨迹、44/44 个探针（基线 20、TASK-137 新增 17、本项新增 7），严格类型及两种生成方案的独立安装均通过。根仓专项 9 个文件 119/119，生成物无漂移，结构粗筛仍为 0 新增、0 过期。格式、链接及 `git diff --check 9c05682` 通过。请初审以本轮的 `snapshot-recovery.test.ts` 路径复测，研究限制和整仓门禁安排不变。
