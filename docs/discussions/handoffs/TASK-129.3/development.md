# TASK-129.3 开发交接 · outline 数据投影与生成能力

共同基线为 `e67a713`，本项直接起点为 `f2763ec`。用 `git log -1 --format=%H -- docs/discussions/handoffs/TASK-129.3/development.md` 定位开发提交。可单独取本项提交复验，无需引入其他子项的功能。任务保持 `In Progress`，两个验收项留待最终隔离审查。

## 接手问题和改动范围

宿主如果用 `structure.dataOnly` 决定是否允许生成，会拒绝可执行的模型。请对同一份输入分别核对静态有效性、JSON 投影、生成命令与真实 Actor 的结果。

[能力手册](../../../XSTATE-COVERAGE.md#静态校验数据投影与代码生成)补上可运行的 `Gate`、判读步骤和四个对照。[结构测试](../../../../packages/statechart-compiler/tests/structure.test.ts)直接从该页读取模型，校验、投影后用[生成夹具](../../../../packages/statechart-compiler/tests/compile-fixture.ts)生成 TypeScript 并加载工厂。两个反例运行打包后的 `generate`，分别检查拒绝原因，并确认未生成机器文件。

本项只增加文档和测试。[报告入口](../../../../packages/statechart-compiler/src/runtime/agent-tools.ts)按文件错误计算 `ok`，把首个错误传给[结构检查](../../../../packages/statechart-compiler/src/runtime/structure.ts)。投影受限只影响机器的 `structure`。`effectsExecuted: false` 说明读取报告时没有执行宿主行为。生成器、结构报告、宿主接口和语言规则均未改动。

## 验收与实测

- **验收 1** 用内建 `toBe` 守卫隔离宿主依赖。`Gate` 没有待绑定槽位，`validate` 和 `outline` 都退出 0，文件诊断为空。`structure.dataOnly` 为 `false`、`definition` 为 `null`。三条 `UNSUPPORTED_STRUCTURE` 分别指向第 2 行第 3 列的上下文、第 6 行第 5 列的 `GO` 守卫和第 7 行第 5 列的 `ENABLE` 无目标赋值。`generate` 退出 0，写入 `out/gate.machine.ts`。
- **验收 2** 以 `Demo` 直连转移为正例。`validate`、`outline`、`generate` 均退出 0，有独立 JSON 定义，`GO` 到达 `ok`。将目标改成不存在的 `missing` 后，静态校验失败且结构报告给出 `INVALID_SOURCE`。另给 `Demo` 增加无初值的数组上下文，静态校验仍通过，结构报告与 `Gate` 同为 `UNSUPPORTED_STRUCTURE`，生成器却拒绝缺失的初值。两个反例的生成命令都退出 1，均未写入机器文件。

在仓库根用 Node 26.15.0、pnpm 12.29.0、Vite+ 1.10.0、XState 6.0.0-beta.14 复验。首次检出先执行 `pnpm install --frozen-lockfile`，本轮复用离线安装和已构建编译器。

```bash
pnpm --silent dlx backlog.md@1.57.4 task view TASK-129.3 --plain
pnpm run build:packages
pnpm exec vp check --deny-warnings packages/statechart-compiler/tests/structure.test.ts docs/XSTATE-COVERAGE.md
pnpm exec vp test run packages/statechart-compiler/tests/{structure,outline-contracts,generate-target,guard-tools,cli-regression,assignment-actor,builtin-guard}.test.ts tests/docs-drift.test.ts
```

实测构建 7/7，通过格式、类型和 lint 检查。8 文件 96 项专项和文档检查全部通过。下列附加步骤在 `apps/web` 的新建临时子目录借用已安装的本地 CLI 和 XState，执行手册的原始模型和 Node 示例，不需要启动 Web 服务。只对已审阅的本仓示例执行。

````bash
node --input-type=module <<'JS'
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs"
import { join } from "node:path"
import { execFileSync } from "node:child_process"
const text = readFileSync("docs/XSTATE-COVERAGE.md", "utf8").split("## 静态校验、数据投影与代码生成")[1].split("\n## ")[0]
const blocks = [...text.matchAll(/^```(sc|js)\r?\n([\s\S]*?)^```/gm)].map(m => m[2])
const cwd = mkdtempSync(join(process.cwd(), "apps/web/.gate-"))
const run = (cmd, args) => execFileSync(cmd, args, { cwd, encoding: "utf8" })
try {
  writeFileSync(join(cwd, "gate.sc"), blocks[0])
  writeFileSync(join(cwd, "run.mjs"), blocks[1])
  for (const command of ["validate", "outline"]) {
    const { files } = JSON.parse(run("pnpm", ["exec", "stateclause", command, "gate.sc", "--json"]))
    console.log(command, files[0].ok, files[0].diagnostics, files[0].machines?.[0]?.structure ?? "")
  }
  console.log(run("pnpm", ["exec", "stateclause", "generate", "gate.sc", "-d", "out"]))
  console.log(run(process.execPath, ["run.mjs"]))
} finally { rmSync(cwd, { recursive: true, force: true }) }
JS
````

实际轨迹依次给出事件、状态值、Actor 状态和 `context.ready`。

```text
GO waiting active false
ENABLE waiting active true
GO ok done true
```

## 审查边界

请确认测试与手册共用同一份 `Gate`，且在 `ready` 两侧分别观察到拒绝和放行。只检查生成文件存在无法证明守卫生效。还要核对两个失败对照的文件诊断、结构诊断与退出码各自独立。此处运行的是受信任的单机示例，未验证外部宿主绑定、独立包分发或任意输入的安全性。整仓验证由协调者在汇合后执行。证据不足或无法独立复现时请按本项退回。
