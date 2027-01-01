# TASK-143 开发交接 · 字符串构造、记录替换和嵌套赋值

## 第一轮起点与范围

开发者 @codex 从 `9c05682` 的独立工作树开始。任务类型为 spike，验收对象是可复跑的对照实验和短提案。沿用 TASK-129.1 的诊断，保留现有合法模型集合和数值算术。不变更生产语法、校验、运行时、生成物或用户手册。

1. 对三种需求各给最小可用模型、候选写法和反例，逐项给出取舍。
2. 用生成的 Actor 与零 `eval` 运行时对照类型和转换、可选字段、对象共享、重复写入及旧快照读取。区分静态拒绝、运行失败与可观察状态。
3. 记录兼容性、待裁定范围、后续采用前的准入和复审条件。

## 计划与复验

先查 ADR、草稿和原任务，再以同源正反例锁定现行行为，并把候选解释与实测行为分开。按仓库版本构建编译器，单 worker 跑专项、指南及文档检查，核对边界、类型、格式和 Git 差异。整仓门禁由协调者统一安排。下文给出文件定位、命令、结果和未验范围，供初审独立复核。

## 第一轮实测与建议

[ADR 0028 草案](../../../adr/0028-construction-and-assignment.md)列出三个完整最小模型和每项取舍。本轮只增加草案、实验和交接记录。[专项用例](../../../../packages/statechart-compiler/tests/runtime/assignment-boundaries.test.ts)在编译器测试目录组织同源输入，调用现有 `compileDualFixture`。它在工作区临时消费者内使用 `--strict` 生成并检查双入口及[测试消费者](../../../../packages/statechart-compiler/tests/runtime/assignment-boundaries.mts.txt)，结束后清理。消费者只通过公开入口和生成包运行。测试不引入生产依赖，未修改边界存量或任何受管产物。

| 验收                 | 实测结论和复核入口                                                                                                                                                                                                                                                                                   |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 · 三种需求分别比较 | `Label` 接收宿主组合的 `zone-北`，拒绝给 `+` 增加文本重载，延后独立构造。已有 `error concat` 会构造带标签的名义错误，不能静默抢占调用。`Replace` 保留完整事件值替换，延后记录字面量。`Update` 推荐宿主逐层复制再整体提交，延后路径写入，拒绝原地修改。                                               |
| 2 · 静态与运行时     | `rejected` 的 17 个反例在 CLI 和 Live 按源码范围及诊断码核对，`generate` 逐文件报告错误、退出 1，未生成目标目录。对照含两侧字符串、混合数值、联合、可选字段、中间对象、错型或缺字段、推导、重复键、同叶、同根兄弟及祖先与后代两种顺序。严格消费者另用 4 个 `@ts-expect-error` 检查非法调用和可选值。 |
| 2 · 算术与快照       | `Arithmetic` 的 `2 + 2 * 3` 得 8，命中 `score#0`。CLI 和 Live 对字符串 `"2"` 均失败且无部分结果。Pure、Effect 规则与 Live 对字符串、`null`、`undefined`、`NaN`、正无穷均抛带位置和分支号的 `RangeError`。三个 Actor 宿主均观察到完整记录替换会丢弃未提供的旧可选键。                                 |
| 2 · 旧值反例         | `Update` 的观察数组各项依次为阶段、动作实参、宿主作用域分数。正确复制得到 `edge 2 2`、`arg 2 7`、`entry 7 7`，旧快照、别名和 `previous` 均为 2，终态输出 7。仅复制根再修改共享叶时，发送前旧对象已被宿主改成 7，以上值全为 7。并行写入另见下节。                                                     |
| 3 · 兼容与复审       | ADR 0028 记录复审所需场景、同步范围、验收与回退条件。未改变任何用户写法、保留字、算术或运行时，未迁移示例、重写发布指南或增加 Changeset。实验不会将候选语义写入默认行为。                                                                                                                            |

初次差分直接比较了整条 `matchedArms`，因 Live 独有的 `sourceLine` 失败。复核 `packages/statechart-compiler/tests/trace-comparison.ts` 后改为逐端校验全部共享字段，并对 Live 额外断言行号。错误路径仍逐端核实源码位置和分支编号。已重跑通过。

## 第一轮待登记一项 · 并行区域在同一微步替换同一个根字段（第二轮已登记 DRAFT-40）

来源为 TASK-143 的多次写入对照。已通过 CLI 查 `并行写入`、`重复写入`、`浅补丁`、`同一步`、`写冲突` 及草稿列表。TASK-28 要求同一补丁重复写键报错，TASK-30 涉及并行完成，基线未找到已覆盖跨区域写冲突的草稿。开发棒待取得统一编号后通过 CLI 登记和回读。首轮提交时保留为待登记，尚未核销或暂缓。

1. 运行下方专项。查找测试源的 `Regions`、消费者末尾 `BOTH` 和 `COMMIT`。初态 `row = {score: 2, cap: 9}`。同一事件令两区域分别写 `event.a` 和 `event.b`，两条边各自都只写一次，两个 `ctx.row.score` 均读 2。
2. `a = {score: 7, cap: 9}`、`b = {score: 2, cap: 5}` 时结果与 `b` 相同，分数更新丢失。交换载荷后结果仍与第二份相同，改为丢失上限更新。Pure、Effect、Live 各复现两次。更新在 `packages/statechart-compiler/src/v6/emit.ts` 的 `renderEdge` 和 `packages/statechart-compiler/src/runtime/machine/lower.ts` 的 `take` 中按边构造。校验器 `packages/statechart-compiler/src/language/transition-values.ts` 的 `checkEffect` 只对本边建立 `written`。XState 6.0.0-beta.14 的 `mergeContextPatch` 浅合并各份补丁。
3. 已验证绕法为 `COMMIT`。由宿主依据同版数据合成 `{score: 7, cap: 5}`，仅区域一写 `row`，区域二仍读旧值并写自己的字段。三端都保留新分数和新上限。该办法需要统一写入者，不能解决宿主传入过期整条记录的问题。
4. 待裁定是否保留上游顺序并说明风险、对可能同时发生的写入预警，或把确定冲突升级为错误。当前无跨区域合并保证。不能假定同一根的兄弟路径可独立提交。该发现正是本次暂不建议引入路径写入的实证之一，本轮不会修改已合法的并行模型。

## 复验步骤

仓库根目录使用 Node 26.15.0、pnpm 12.29.0、Vite+ 1.10.0。XState 6.0.0-beta.14、@xstate/effect 1.0.0-beta.6、Effect 4.2.1。干净工作树先按锁文件安装。下面第一组直接复验本项。

```bash
pnpm install --frozen-lockfile
pnpm run build:packages
pnpm exec vp test run packages/statechart-compiler/tests/runtime/assignment-boundaries.test.ts --maxWorkers=1
```

以下命令从草案直接提取三份精简模型，在禁用动态代码生成的 Node 中加载浏览器入口并运行。三次均应以 `done` 结束，断言涵盖最终上下文。

````bash
node --disallow-code-generation-from-strings --input-type=module <<'NODE'
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { loadLiveMachine } from "./packages/statechart-compiler/dist/browser.mjs"
const require = createRequire(new URL("./packages/statechart-compiler/package.json", import.meta.url))
const { createActor } = require("xstate")
const text = readFileSync("docs/adr/0028-construction-and-assignment.md", "utf8")
const samples = [...text.matchAll(/^```sc\n([\s\S]*?)^```/gm)]
assert.equal(samples.length, 3)
const row = { name: "B", score: 7 }
const seed = { stats: { score: 2, cap: 9 }, tag: "keep" }
const next = { ...seed, stats: { ...seed.stats, score: 7 } }
const cases = [
  ["Label", {}, { text: ["zone-", "北"].join("") }, { label: "zone-北" }],
  ["Replace", { seed: { name: "A", score: 2, note: "old" } }, { next: row }, { row }],
  ["Update", { seed }, { next }, { board: next, previous: 2 }],
]
for (const [i, [name, input, payload, expected]] of cases.entries()) {
  const live = await loadLiveMachine(samples[i][1], { input })
  assert(live.ok, JSON.stringify(live.diagnostics))
  assert.equal(live.bundle.machineName, name)
  const event = { type: "SET", ...payload }
  live.bundle.validateEvent(event)
  const actor = createActor(live.machine).start()
  try {
    actor.send(event)
    const snapshot = actor.getSnapshot()
    assert.equal(snapshot.status, "done")
    assert.deepEqual(snapshot.context, expected)
    console.log(name, snapshot.status, snapshot.context)
  } finally {
    actor.stop()
  }
}
NODE
````

## 专项与交接边界

在根目录继续执行以下命令。编译器按本包配置检查类型，脚本按消费者配置另做严格编译。两组测试均用一个 worker，避免同时操作临时消费者。

```bash
pnpm exec vp check packages/statechart-compiler/tests/runtime/assignment-boundaries.test.ts
node node_modules/typescript/bin/tsc --noEmit --project packages/statechart-compiler/tsconfig.json
pnpm exec vp run audit:boundaries
pnpm exec vp test run packages/statechart-compiler/tests/runtime/assignment-boundaries.test.ts packages/statechart-compiler/tests/{assignment-actor,machine-values,diagnostic-codes,numeric-syntax,numeric-emit-actor,optional-values,live-machine-differential,rule-differential}.test.ts --maxWorkers=1
pnpm exec vp test run tests/architecture tests/workspace.test.ts packages/statechart-compiler/tests/{guides,skill}.test.ts tests/docs-drift.test.ts --maxWorkers=1
pnpm exec vp fmt --check docs/adr/0028-construction-and-assignment.md docs/discussions/handoffs/TASK-143/development.md packages/statechart-compiler/tests/runtime/assignment-boundaries.test.ts
git diff --check 9c05682 HEAD
```

实测构建 7/7，编译器类型检查、定向 `vp check` 通过，边界粗筛 0 新增、21 存量、0 过期。语言和运行专项 9 文件 134 项，架构、指南和文档 5 文件 81 项，共 215 项。新增用例在第一组内，另有上方 3 份草案模型的直接运行。根任务仍为 In Progress，AC 由后续独立交接核销。

初审请先复跑专项并核对关键位置。重点验证交换两份记录后确实换了保留下来的值、单写者能同时保存两处修改，区分宿主主动改写共享对象与状态机自身修改。再对照 `git diff --name-status 9c05682 HEAD`，应只有本任务的记录、提案和两份测试文件。本轮未修改生产代码和发布物。测试覆盖 Node 中的浏览器公开入口，未操作浏览器界面或 VS Code，未启用任何候选文法。整仓 `verify` 与独立打包由协调者统一排队。

## 第二轮开发补记 · DRAFT-40 已登记

起点 `05078ba` 已合入首轮 `add7ddb`、初审计划和其他任务的组合基线。本轮只补齐上轮待登记项，首轮研究结论不变。通过 Backlog CLI 重新检索任务、列出 26 项已有草稿并逐份回读检索标题与正文。未找到覆盖同一微步跨区域写入的记录。DRAFT-39 处理生成文件名冲突，与本问题无关。

已登记并回读 **DRAFT-40**，来源、复现、影响、单一写入者的绕法与过期数据风险均在草稿中。TASK-143 的引用和开发记录已回链。当前仍为 Draft，需裁定文档说明、静态警告或确定冲突时报错的取舍。未把现有执行顺序提升为保证，也未改变任何合法模型。

```bash
pnpm --silent dlx backlog.md@1.57.4 draft view DRAFT-40 --plain
pnpm --silent dlx backlog.md@1.57.4 task view TASK-143 --plain
pnpm run build:packages
pnpm exec vp test run packages/statechart-compiler/tests/runtime/assignment-boundaries.test.ts packages/statechart-compiler/tests/cli/check-generated.test.ts --maxWorkers=1
node node_modules/typescript/bin/tsc --noEmit --project packages/statechart-compiler/tsconfig.json
pnpm exec vp test run tests/docs-drift.test.ts --maxWorkers=1
pnpm exec vp fmt --check docs/discussions/handoffs/TASK-143/development.md
git diff --check 05078ba HEAD
```

组合基线下构建 7/7，赋值与 CLI 检查 11/11，文档检查 9/9，类型、格式和生成物检查通过，上文 3 份草案模型再次全部完成。两份记录覆盖、交换输入与单一写入者对照在三端结果不变。初审请按本节命令核对草稿、任务回链及组合行为，首轮改动可单独用 `git diff 9c05682 add7ddb` 核对。TASK-143 保持 In Progress，三项 AC 留待后续核销。
