# TASK-133 开发交接

## 开发棒 · 第一轮

起点为 `2ec7aa3abdf6e9d3d72c8a461ca6169b3f8e5d40`。由 @codex 负责本项开发。以 Backlog 中 TASK-133 三条验收标准为准，范围限于编译器的单源码只读分析、公开入口、契约文档和回归用例。保留现有纯数据投影、语言和执行器语义，不添加业务区间判定或回调执行。

1. 核对 Node 和浏览器两端的单源码验证与 `compileModuleIR`。用消费方测试先固定版本、序列化、只读性、规范路径、有序分支及位置、无效源码和无法表示的输入。
2. 在已验证的临时文档内复用语义 IR，发布两端一致的只读视图。单独核对上下文、守卫、匹配、定时、完成与调用分支。用下游代码从条件和目标找出失败次数的单点例外。
3. 验证专项测试、编译器声明和构建、公开包入口、结构投影回归、文档与边界。交接中记录独立复现和未覆盖范围。整仓门禁由协调者排队。

## 第一轮结果 · READY

开发棒已完成三项验收的实现与专项验证。Backlog 保留 `In Progress`，三项均未勾选。当前候选包含本记录以及新增的编译器 minor 变更集 `.changeset/public-schools-tan.md`。初审零轮见同目录 [review.md](review.md)，本轮没有上游退回。

### 第 1 版公开契约与证据

- **AC1**　`packages/statechart-compiler/src/index.ts` 与 `src/browser.ts` 均公开 `analyzeStatechartSource(source)`。返回的 `AnalysisSourceReport` 带 `schemaVersion: 1`、`effectsExecuted: false`，可递归只读并整体做 JSON 往返。版本只标识数据结构。兼容时可加字段，删除或改变含义、出现必须识别的新分支种类时升级版本。字段读取顺序、位置与错误契约见 [XState 能力表](../../../XSTATE-COVERAGE.md#只读状态图和规则视图)和 [npm 用户示例](../../../../packages/statechart-compiler/README.md#inspect-a-machine-without-running-it)。
- **AC2**　`src/runtime/agent-tools.ts` 在 `withSourceDocument` 清理前校验单段源码，`src/ir/view.ts` 直接消费 `compileModuleIR`，补齐带并行区域的路径、初态引用和规则条件范围。声明与 IR 缺边、缺臂时返回诊断。所有机器一并发布或全部拒绝。无效源码、无机器、无法完整表示分别返回 `invalid-source`、`no-machine`、`unsupported-structure`，失败均为 `view: null`。既有 `outlineStatechartSource`、纯数据定义、语法、AOT 与 Live 均未改。静态视图可描述宿主调用，无法预言宿主返回值。
- **AC3**　`packages/statechart-compiler/tests/runtime/analysis-consumer.test.ts` 仅从实际包根和 `/browser` 导入。消费方从初态走到 `Session.Open`，按 `FAILED` 事件找到 `match` 和首命中规则表，按序匹配目标。在 1 至 7 中检查预期冷却区间 2 至 6，先找到例外 `[4]`，改为 5 得 `[5]`，范围臂移到前面得 `[]`。换成示例不解释的 `!=` 时消费方明确停止。模型声明的守卫与动作无需任何实装。区间逻辑只存在于消费方。

### 复现与回归

在仓库根使用 Node 26.15.0、pnpm 12.29.0、Vite+ 1.10.0。下面各命令可独立重跑，首次检出先冻结安装。消费测试使用实际 `dist` 入口，源码发生变化后需先重新打包编译器。

```sh
pnpm install --frozen-lockfile
pnpm exec vp run '@stateclause/compiler#build:unit'
pnpm exec tsc --noEmit -p packages/statechart-compiler/tsconfig.json
pnpm exec vp run audit:boundaries
pnpm exec vp test run --maxWorkers=1 packages/statechart-compiler/tests/runtime/analysis packages/statechart-compiler/tests/{ir,structure,outline-contracts,legacy-validation,agent-tools}.test.ts packages/statechart-compiler/tests/runtime/workspace.test.ts tests/architecture tests/workspace.test.ts tests/docs-drift.test.ts
pnpm exec vp check packages/statechart-compiler/src/{index,browser,ir/view,runtime/agent-tools}.ts packages/statechart-compiler/tests/runtime/analysis*.test.ts scripts/smoke-compiler.mjs docs/XSTATE-COVERAGE.md packages/statechart-compiler/README.md .changeset/public-schools-tan.md docs/discussions/handoffs/TASK-133/development.md
pnpm run changeset status --since 2ec7aa3 --verbose
git diff --check 2ec7aa3 HEAD
```

1. 基线先写 6 项回归，均报 `analyzeStatechartSource is not a function`。首版冻结时重复写入共享事件的位置，`GO | START` 复现后改为跳过已冻结对象。额外模拟 IR 遗失转移，原实现返回成功。改为逐态核对声明和分支数量后，丢整条边或只丢一臂均指向样例第 5 行，下一次请求仍正常。
2. 最终 11 个文件 125 项全部通过，含两份新测试共 9 项。`tests/runtime/analysis.test.ts` 另测无出边、带警告、纯规则、多机、语法和引用错误、同名区域子态、可选事件、历史、调用结果和定时器。消费测试用含表情的 CRLF 字符串直接按 UTF-16 偏移切回原文。包 README 代码实跑打印 `On`，能力表样例打印第 4、5、6 行，最后一条兜底。
3. 编译器构建、类型与定向 `vp check` 通过。模块粗筛为 333 个文件，0 新增、21 存量、0 过期。Changesets 对照基线发现 `@stateclause/compiler` minor 和扩展自动跟随的 patch。无依赖、生成清单或受管源码漂移。
4. 从 `scripts/smoke-compiler.mjs` 的 `stageCompiler` 复制运行闭包，用 Node 直接消费包根和浏览器两端声明，TypeScript 6 的 NodeNext、Bundler 严格检查均通过，嵌套数组和状态路径不可写。`checkBrowser` 用 Vite 打 IIFE，在禁用字符串和 WASM 代码生成的上下文中检查成功，首条匹配目标为 `Denied`，规则首个比较符为 `<`。可单独重跑这段浏览器验收。

```sh
node --input-type=module <<'NODE'
import { mkdtempDisposableSync } from "node:fs"
import { resolve } from "node:path"
import { stageCompiler, checkBrowser } from "./scripts/smoke-compiler.mjs"
using dir = mkdtempDisposableSync(resolve(".task133-check-"))
stageCompiler(dir.path)
await checkBrowser(dir.path)
NODE
```

5. 以下 45 份文本逐文件做差分。37 份成功，7 份单独解析有错误，1 份仅有声明。原校验器的错误保留，两个入口始终一致，全部能 JSON 往返。要求同目录其他文件的示例按单文本检查，不能据此判断整个目录有错。

```sh
node --input-type=module <<'NODE'
import assert from "node:assert/strict"
import { globSync, readFileSync } from "node:fs"
import * as api from "./packages/statechart-compiler/dist/index.mjs"
import * as browser from "./packages/statechart-compiler/dist/browser.mjs"
const totals = {}
for (const file of globSync(["examples/models/**/*.sc", "skills/stateclause/examples/**/*.sc"])) {
  const text = readFileSync(file, "utf8")
  const validated = await api.validateStatechartSource(text)
  const report = await api.analyzeStatechartSource(text)
  assert.deepEqual(report, await browser.analyzeStatechartSource(text))
  assert.deepEqual(report, JSON.parse(JSON.stringify(report)))
  const status = report.ok ? "ok" : report.error.code
  assert.equal(status, !validated.ok ? "invalid-source" : validated.machineName ? "ok" : "no-machine")
  if (status !== "no-machine") assert.deepEqual(report.diagnostics, validated.diagnostics)
  totals[status] = (totals[status] ?? 0) + 1
}
console.log(totals)
NODE
```

### 已有边界和下一棒

复用了 **DRAFT-12** 的旧式初值校验边界，已用 CLI 回读，无新草稿。只写 `machine Q { context { n: number = false } initial Done final Done }` 时，原校验器和新视图都给出成功，但生成 TypeScript 会报 TS2322。将 `false` 改为 `0` 后同一检查通过。可在包内空测试目录保存 `q.sc`，用 `node packages/statechart-compiler/dist/cli/main.mjs generate <目录>/q.sc -d <目录>/out`，再跑 `pnpm exec tsc --ignoreConfig --target ES2023 --module ESNext --moduleResolution Bundler --strict --noEmit --skipLibCheck <目录>/out/q.machine.ts`。旧式模型是否统一改为警告或错误由 DRAFT-12 另议。分析保留声明与初值，随现有静态诊断发布，不改语言接受范围。

初审请首先独立复查实际制品、序列化、路径与源码切片，再改动单点、顺序及输入合法性，核实故障时不返回空图。终审应从干净候选重建后复验。整仓 `pnpm run verify` 及完整打包门禁由协调者排队，本棒没有将专项通过视为整仓通过。此处浏览器验收使用真实浏览器打包器和隔离脚本环境，未操作图形浏览器或外部服务。
