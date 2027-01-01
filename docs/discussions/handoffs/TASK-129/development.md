# TASK-129 开发交接 · 动态策略接入

第一轮合并候选为 `a253edb0915c257a3c55f468a51cc0fb41211b25`，共同基线为 `e67a713f93bca096300f518cd2f5b821c402838b`。父项的首次分工记录在 `f2763ec`，本次只补父项记录和验收证据。两项 AC 均留给独立审查，父项保持 `In Progress`。

第二轮开发候选为 `05e1ca1`。请以文末「第二轮开发 · 返工后汇合复验」的范围和命令复核实际撤回，前文保留第一轮证据。

## 子项与独立交付

| 分工 | 子项开发记录                               | 独立提交  | 审查入口与原开发实测                                                                 |
| ---- | ------------------------------------------ | --------- | ------------------------------------------------------------------------------------ |
| A    | [TASK-129.1](../TASK-129.1/development.md) | `278eabe` | [解析诊断](../../../DSL-SYNTAX.md)覆盖空括号与三类赋值错误。312 项通过               |
| B    | [TASK-129.2](../TASK-129.2/development.md) | `5712b53` | [编辑器快速修复](../../../VSCODE.md)仅对可验证的内联比较提取谓词。445 项通过         |
| A    | [TASK-129.3](../TASK-129.3/development.md) | `9208fd9` | [投影与生成](../../../XSTATE-COVERAGE.md)区分静态错误、投影受限和生成失败。96 项通过 |
| B    | [TASK-129.4](../TASK-129.4/development.md) | `04cf35f` | [独立消费](../../../EMIT-PKG.md)检验默认 Pure 包与两种宿主。24 项通过                |
| B    | [TASK-129.5](../TASK-129.5/development.md) | `5036b5f` | [清理示例](../../../LIVE-MACHINE.md)区分取消与求值异常。33 项通过                    |

各行计数来自子项开发时的专项测试，范围重叠。表内记录分别包含改动文件、触发条件、反例、命令与限制。复核原始单项时从共同基线取该项的普通提交。实际撤回只处理该项的交付文件，保留 Backlog 及全部交接历史。以下往返实验仅用于追溯第一轮的 Git 结果。

**AC 1**　五项各自能在共同基线上应用再撤回，也能在合并候选上撤回再应用。每次往返 Git 树均与起点相同。把五个补丁按任务号顺序连同 `f2763ec` 重放，得到候选的完整树 `d2804f433e9ce08ecc731f7e259250cd331e7291`。以下命令只用临时索引检验补丁，功能实测见各项记录和下方合并验证。未在五种撤回组合上分别跑整仓测试。

```bash
python3 - <<'PY'
import os, subprocess, tempfile
with tempfile.TemporaryDirectory() as directory:
    env = dict(os.environ, GIT_INDEX_FILE=directory + "/index")
    def git(*args, data=None):
        return subprocess.check_output(["git", *args], input=data, env=env)
    children = "278eabe 5712b53 9208fd9 04cf35f 5036b5f".split()
    for child in children:
        patch = git("diff", "--binary", child + "^", child)
        for ref, flags in [("e67a713", [[], ["-R"]]), ("a253edb", [["-R"], []])]:
            git("read-tree", ref)
            for flag in flags:
                git("apply", "--cached", *flag, data=patch)
            assert git("write-tree") == git("rev-parse", ref + "^{tree}")
        print(child, "OK")
    git("read-tree", "e67a713")
    for child in children + ["f2763ec"]:
        git("apply", "--cached", data=git("diff", "--binary", child + "^", child))
    assert git("write-tree") == git("rev-parse", "a253edb^{tree}")
    print(git("write-tree").decode().strip())
PY
```

## 第一轮汇合复验

在仓库根用 Bash 执行。实测为 Linux x64、Node.js 26.15.0、npm 11.19.1、pnpm 12.29.0、Vite+ 1.10.0、工作区编译器 0.3.0、XState 6.0.0-beta.14。补丁检查使用 Python 3。需要包含上述提交的本地历史和依赖缓存或网络。

```bash
pnpm install --frozen-lockfile
pnpm run verify
node scripts/check-generated.mjs
git diff --check e67a713..a253edb
pnpm run changeset status --since=e67a713 --verbose
pnpm --dir apps/vscode run vsix
unzip -l apps/vscode/stateclause.vsix
```

第一次运行因云环境切换中断。第二次运行 `pnpm run verify` 时同一环境有其他验证任务。格式检查 564 文件通过，400 文件通过 lint、类型检查，模块检查覆盖 327 文件、865 条边，无新增或过期项。隔离包检查通过。整仓测试 149 文件共 1,881 项，1,873 项通过，7 个文件中的 8 项报 `TestTimeoutError`。`invoke` 用例达到 15 秒，另 7 项达到 5 秒，整条命令退出 1。生产烟测因此未在依赖链末尾执行，单独运行通过。生成物与差异检查通过，两个 Changeset 合并计算出编译器和扩展均为 minor。

以下保留原断言和超时值，在同一候选上复跑全部失败文件和文档测试。

```bash
GOMAXPROCS=2 pnpm exec vp test run --maxWorkers 1 packages/statechart-compiler/tests/{builtin-guard,count-validation,invoke,numeric-live,simulate,structure}.test.ts tests/workspace.test.ts tests/docs-drift.test.ts
node scripts/smoke-production.mjs
```

专项 8 文件共 117 项，116 项通过。TASK-129.3 所在的 `structure.test.ts` 全部通过，先前超时的是将对照模型 `Demo` 的独立投影与生成的 Actor 进行比对的用例。剩余 `numeric-live.test.ts:50` 在一次测试内顺序启动三个 CLI 耗时 6,579 毫秒，触及 `DRAFT-34` 已记录的 5 秒限制。结束桌面测试后，单独运行下列测试命令，10 项通过，原先超时的用例耗时 2,016 毫秒。再次按上方同一专项命令复跑 8 个文件，117 项全部通过，耗时 28.34 秒。

```bash
pnpm --silent dlx backlog.md@1.57.4 draft view DRAFT-34 --plain
VP_RUN_CONCURRENCY_LIMIT=1 VITEST_MAX_WORKERS=1 pnpm exec vp test run packages/statechart-compiler/tests/numeric-live.test.ts --reporter=verbose
```

各轮检查有重复用例，未累加为新的测试总数。整仓命令本轮没有一次性通过，最新整合候选由协调者安排独占验证。

**AC 2**　产品源码的变更只涉及编译器的文档校验器和编辑器服务。文法、生成器、回放及 Live 的实现和宿主签名均无差异。以下按同一候选重跑示例，尤其核对会同时经过两项改动的输入。

- **诊断与编辑器**　离线 Chromium 156.0.8078.79 和构建后的 CLI 对 16 个反例、5 个正例的诊断数组一致。无参宿主写成裸名，合法的 `Timeout()` 与 `invoke run: Child()` 仍可使用。VSIX 构建 5/5 通过，安装包内有 9 项。按 TASK-129.2 的 `xvfb-run` 命令使用 Linux 版 VS Code 1.151.1，扩展宿主 Node 24.22.3。与整仓任务并行时开发宿主在 90 秒处超时。整仓退出后，原脚本复跑通过开发宿主、隔离安装和窗口重载。守卫直接比较和同名冲突都报告 `transition-guard-comparison`，只有前者提供提取。开发宿主还通过 48 个模型的格式化检查和语言服务重启验证。
- **投影与生成**　按 TASK-129.3 的附加脚本执行手册原文。`Gate` 的 `validate` 与 `outline` 文件诊断均为空。结构层三条 `UNSUPPORTED_STRUCTURE` 分别在第 2 行第 3 列、第 6 行第 5 列和第 7 行第 5 列，`dataOnly: false`、`definition: null`。`generate` 成功写出 `out/gate.machine.ts`。依次发送 `GO`、`ENABLE`、`GO`，观察到 `waiting active false`、`waiting active true`、`ok done true`。结构测试还覆盖目标缺失的 `INVALID_SOURCE` 和无初值数组通过静态校验但生成失败的对照。
- **独立宿主**　运行 TASK-129.4 记录的两段命令。仓外同一份归档只有清单、JS 与类型声明。npm 和 pnpm 分别创建锁文件，安装的 JS 与声明各自通过 `cmp`。两个宿主均通过严格类型检查并输出一次 `Open done Ada`。去掉动作组均得到 TS2741，让动作返回数组长度均得到 TS2322。
- **回收**　从手册提取 TASK-129.5 的 JS 原文，在编译器包内用 Node 执行，依次输出 `Cancelled done` 和 `Loading error`。异常时不执行退出动作，两次实验都在收尾前中止调用并回收宿主计时器一次。仅在内存里去掉错误订阅中紧跟 `errors.push(error)` 的 `release()`，取消仍通过，异常路径在收尾前因 `0 !== 1` 退出 1。

离线 Chromium 复验需要可用的 Playwright 和 `/usr/bin/chromium`，其余分发与清理步骤见表内相应记录。以下提取并执行当前候选内已经核对的两个手册探针。

```bash
set -eo pipefail
for item in TASK-129.1 TASK-129.3; do
  sed -n '/^node --input-type=module/,/^JS$/p' "docs/discussions/handoffs/$item/development.md" | bash -e
done
```

## 同一输入的诊断、修复与回放

用缺逗号的赋值和内联比较交叉检查 TASK-129.1 与 TASK-129.2。原文同时选中 `==` 和 `b`，即使只请求比较诊断的操作，编辑器也不提供修复。补上逗号后只给出一次提取 `same` 的操作。实际应用后无诊断，先传 2 保持 `Locked` 且两个赋值均未发生，再传 1 到达 `Open` 且字段变为 1 和 2。

将原文和修复后的文本通过标准输入发给构建后的 MCP。对照 [MCP 手册](../../../MCP.md)，四项工具对原文都报告 `invalid-source` 及两个具体诊断，静态工具仍返回普通结果，回放工具带 `isError`。修复后依次构造未知事件、越过步数上限、错误初始预期及误用 `ctx` 的参数，错误分类分别为 `invalid-event`、`step-limit`、`assertion-failed`、`invalid-arguments`。同一进程随后可成功模拟并校验，轨迹和 Live 一致。

```bash
(
cd packages/statechart-compiler
node --input-type=module <<'JS'
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { EmptyFileSystem, TextDocument } from "langium"
import { parseHelper } from "langium/test"
import { createActor } from "xstate"
import { createStatechartServices, loadLiveMachine } from "./dist/index.mjs"
const input = `machine Gate {
  context { generation: number = 1 a: number = 0 b: number = 0 }
  events { OPEN(generation: number) }
  initial Locked
  state Locked { on OPEN [event.generation == ctx.generation] -> Open assign { a = 1 b = 2 } }
  final Open
}`
async function request(source) {
  const { Statechart } = createStatechartServices(EmptyFileSystem)
  const doc = await parseHelper(Statechart)(source, { documentUri: "file:///gate.sc", validation: true })
  const text = doc.textDocument
  const diagnostics = doc.diagnostics.map(d => [d.code, text.getText(d.range)])
  const issue = doc.diagnostics.find(d => d.code === "transition-guard-comparison")
  const actions = issue ? await Statechart.lsp.CodeActionProvider.getCodeActions(doc, {
    textDocument: { uri: text.uri }, range: issue.range,
    context: { diagnostics: [issue], only: ["quickfix"] }
  }) : []
  return { text, diagnostics, actions }
}
const both = await request(input)
assert.deepEqual(both.diagnostics, [["transition-guard-comparison", "=="], ["missing-assign-comma", "b"]])
assert.equal(both.actions.length, 0)
const one = await request(input.replace("1 b = 2", "1, b = 2"))
assert.deepEqual(one.diagnostics, [["transition-guard-comparison", "=="]])
assert.equal(one.actions.length, 1)
const source = TextDocument.applyEdits(one.text, one.actions[0].edit.documentChanges[0].edits)
assert.deepEqual((await request(source)).diagnostics, [])
const actor = createActor((await loadLiveMachine(source)).machine).start()
try {
  for (const generation of [2, 1]) {
    actor.send({ type: "OPEN", generation })
    const { value, context } = actor.getSnapshot()
    assert.deepEqual([value, context.a, context.b], generation === 2 ? ["Locked", 0, 0] : ["Open", 1, 2])
  }
} finally { actor.stop() }
const steps = [2, 1].map(generation => ({event: { type: "OPEN", generation }}))
const call = (name, args) => ({ method: "tools/call", params: { name, arguments: args } })
const bad = { source: input }
const messages = [
  { method: "initialize", params: { protocolVersion: "2025-03-26" } },
  call("validate_sc", bad), call("outline_sc", bad), call("simulate_sc", {...bad, steps}),
  call("test_sc", {...bad, initial: {state: "Locked", calls: []}, steps: []}),
  call("simulate_sc", {source, steps: [{event: { type: "UNKNOWN" }}]}),
  call("simulate_sc", {source, steps, maxSteps: 1}),
  call("test_sc", {source, initial: {state: "Open", calls: []}, steps: []}),
  call("eval_sc_ruleset", {source, input: {ctx: {}}}),
  call("simulate_sc", {source, steps}), call("validate_sc", {source})
]
const run = spawnSync(process.execPath, ["dist/mcp/main.mjs"], {
  encoding: "utf8", timeout: 15000,
  input: messages.map((m, id) => JSON.stringify({jsonrpc: "2.0", id, ...m})).join("\n") + "\n"
})
assert.equal(run.status, 0, run.stderr)
const replies = run.stdout.trim().split("\n").map(line => JSON.parse(line).result).slice(1)
const payloads = replies.map(r => r.structuredContent)
for (const report of payloads.slice(0, 4)) {
  assert.deepEqual([report.ok, report.machineName, report.errorCount, report.warningCount], [false, "Gate", 2, 0])
  assert.deepEqual(report.diagnostics.map(d => d.code), both.diagnostics.map(([c]) => c))
}
const codes = payloads.map(r => r.error?.code ?? r.ok)
assert.deepEqual(codes, [...Array(4).fill("invalid-source"), "invalid-event", "step-limit", "assertion-failed", "invalid-arguments", true, true])
assert.deepEqual(replies.map(r => !!r.isError), [false, false, true, true, true, true, true, true, false, false])
assert.deepEqual(payloads[8].trace.map(s => s.state), ["Locked", "Locked", "Open"])
console.log(codes)
JS
)
```

## 第一轮交接范围

本轮覆盖合成模型、本地归档和 Linux 上的宿主。未发布包或扩展，未验证 Windows、macOS 和其他版本组合。审查时请按表中提交与开发记录分别复核，重点检查独立语法错误是否误删、错误未清时是否误给修复，以及投影报告是否被误当作生成前提。若实现或证据不符，请在对应子项的审查记录写明复现输入、实际与预期结果及待补内容。需等五项和父项均通过隔离复核后再核销。

## 第二轮开发 · 补验中退回 TASK-129.2

候选 `6a2effd3d703093db5bf590664f0fd9648785d3a` 已合入 TASK-129.1 的 `55510c3` 和 TASK-129.2 的 `0e203ef`。父项第一轮终审要求复核保留历史的单项撤回。第一轮临时索引脚本只证明补丁能往返，不能据此直接撤回整个开发提交。实际撤回须保留 `backlog/` 和 `docs/discussions/handoffs/`。五项合并复验留待下轮，父项 AC 仍未核销。

**RETURN TASK-129.2**　额外按 TASK-129.1 相同的单项交付条件检查。在共同基线 `e67a713` 只应用 `5712b53` 和 `0e203ef` 时，未包含后来的终审文档。`docs/discussions/handoffs/TASK-129.2/development.md` 第 53 行的 `final.md` 和 `../TASK-129/final.md` 都不存在。原有源码和测试在该副本中仍在，故此处与撤回产品时的断链可分别复验。仓库的真实链接检查在第一处停止，1 项失败、7 项跳过，断言指向 `final.md`。不影响第一轮功能证据。

从仓库根执行。Python 3 使用临时索引和离线 pnpm 缓存，不写当前工作树。第一次执行不设置 `NEXT_FIX`。开发棒补正后，可将 `NEXT_FIX` 设为仅改本项记录的后续提交号，脚本会同时要求两个历史目标仍未引入、链接检查通过。

```bash
python3 <<'ISOLATED'
import os, subprocess, tempfile
from pathlib import Path
with tempfile.TemporaryDirectory() as tmp:
    env = dict(os.environ, GIT_INDEX_FILE=tmp + "/index")
    def git(*args, data=None):
        return subprocess.check_output(["git", *args], input=data, env=env)
    git("read-tree", "e67a713")
    fix = os.environ.get("NEXT_FIX")
    for commit in ["5712b53", "0e203ef"] + ([fix] if fix else []):
        git("apply", "--cached", data=git("diff", "--binary", commit + "^", commit))
    copy = Path(tmp) / "copy"
    git("checkout-index", "--all", "--prefix=" + str(copy) + "/")
    doc = copy / "docs/discussions/handoffs/TASK-129.2/development.md"
    assert doc.is_file()
    for target in ["final.md", "../TASK-129/final.md"]:
        assert not (doc.parent / target).exists()
    for path in ["src/language/quick-fixes/guard-comparison.ts", "tests/lsp/guard-comparison.test.ts"]:
        assert (copy / "packages/statechart-compiler" / path).is_file()
    subprocess.run(["pnpm", "install", "--offline", "--frozen-lockfile"], cwd=copy, check=True)
    test = ["pnpm", "exec", "vp", "test", "run", "--maxWorkers", "1", "tests/docs-drift.test.ts",
            "-t", "repository docs contain no broken relative Markdown links"]
    result = subprocess.run(test, cwd=copy, capture_output=True, text=True)
    out = result.stdout + result.stderr
    print(out)
    if fix:
        assert result.returncode == 0
    else:
        assert result.returncode == 1 and "TASK-129.2/development.md has broken link -> final.md" in out
ISOLATED
```

请 TASK-129.2 开发棒保留历史位置，可用 `git show fd04d96:docs/discussions/handoffs/TASK-129.2/final.md` 和 `git show fd04d96:docs/discussions/handoffs/TASK-129/final.md` 替代两处依赖终审文件在场的链接。无需引入新的审查文件、修改产品或改变检查规则。请同时保留普通状态和单独撤回交付内容时的检查，之后再交独立审查。

## 第二轮开发 · 返工后汇合复验

本节补齐上次退回后的交接，取代第一轮的撤回操作说明。候选为 `05e1ca1fc3add17e96e5eb5a931fdadf323880fe`。TASK-129.1 修订为 `55510c3`，TASK-129.2 在 `0e203ef` 后补交 `05e1ca1`。两项均只改记录。父项继续保留两条待复核的 AC，未改任何审查裁决。

### 单独撤回的范围

**保留 `backlog/` 和 `docs/discussions/handoffs/` 下的全部记录。** 表中的原提交同时携带任务与开发记录，整提交反向应用会删掉历史。第一轮往返脚本只用于验证原补丁的可逆性。对本轮未升版的候选，实际撤回采用下表限定的变更，后续修订提交全部保留。

| 子项  | 原提交及交付文件数 | 撤回内容                                                         | 原手册位置，可用 `git show 提交:路径` 查阅                                            |
| ----- | ------------------ | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| 129.1 | `278eabe`，4       | 校验器、诊断测试、手册、Changeset                                | `278eabe:docs/DSL-SYNTAX.md` 第 1042 行「9. 常见报错速查」，五条提示在第 1051–1055 行 |
| 129.2 | `5712b53`，8       | 三份编辑器源码、守卫测试、宿主探针、扩展 README、手册、Changeset | `5712b53:docs/VSCODE.md` 第 99 行「快速修复」，比较示例在第 103 行                    |
| 129.3 | `9208fd9`，2       | 手册和结构测试                                                   | `9208fd9:docs/XSTATE-COVERAGE.md` 第 68 行「静态校验、数据投影与代码生成」            |
| 129.4 | `04cf35f`，1       | 分发手册                                                         | `04cf35f:docs/EMIT-PKG.md` 第 64 行「在独立 npm 和 pnpm 项目中消费同一归档」          |
| 129.5 | `5036b5f`，2       | Live 手册和文档测试                                              | `5036b5f:docs/LIVE-MACHINE.md` 第 194 行「取消和求值异常时回收宿主资源」              |

按一项核对时，在干净的候选分支从仓库根运行以下 Bash 命令，把 `id` 替换为表中的原提交。第一条 Git 命令列出文件，第二条仅检查反向补丁能否应用。本轮五项均可应用。

```bash
set -eo pipefail
id=278eabe
scope=(-- . ':(exclude)backlog/**' ':(exclude)docs/discussions/handoffs/**')
git diff --name-status "$id^" "$id" "${scope[@]}"
git diff --binary "$id^" "$id" "${scope[@]}" | git apply --reverse --check
```

实际撤回时，经核对范围后将同一条 `git apply` 的 `--check` 换成 `--index`。检查 `git diff --cached --name-status` 与 `git diff --cached --check`，确认只改该项交付内容。在恢复或提交前运行下方同名链接检查，另按剩余功能重建并验证。补丁冲突、文件数不符或版本流程已消费 Changeset 时，应根据当前状态重新核对变更。不要强制覆盖后续修改或补回已消费的文件。

### 中间状态与恢复检查

Linux、Node.js 26.15.0、pnpm 12.29.0、Python 3。需要完整本地历史和离线依赖缓存。下面用临时索引从两个起点分别展开五个独立副本，仓库工作树和真实索引均不改动。默认核对当前 `HEAD`，指定原实测候选时先设 `export INTEGRATION=05e1ca1`，结束后 `unset INTEGRATION`。

- `deliver` 从共同基线 `e67a713` 取单项原提交和本项全部修订。确认开发记录、任务与新增交付文件在场。链接检查 5/5 通过，撤销临时补丁后五次均恢复基线树 `58e2ec03b38bebf6b8603763d5ca38425c5d4504`。
- `withdraw` 从整合候选每次只撤一项。逐项比对临时索引与候选的变更路径，恰为 4、8、2、1、2 个文件，且新增的源码、测试及 Changeset 随对应子项撤回。检查发生在恢复之前，5/5 通过。重放交付补丁后五次均恢复 `05e1ca1` 的树 `2e3c1f26cbcd38096408ca48008d81042179f84d`。后续提交应与各自起始树比较。

```bash
python3 <<'CHECK129'
from pathlib import Path
from tempfile import TemporaryDirectory
from subprocess import check_output, run
import os

candidate = os.environ.get("INTEGRATION", "HEAD")
cases = [("278eabe", ["55510c3"], 4), ("5712b53", ["0e203ef", "05e1ca1"], 8),
         ("9208fd9", [], 2), ("04cf35f", [], 1), ("5036b5f", [], 2)]
scope = ["--", ".", ":(exclude)backlog/**", ":(exclude)docs/discussions/handoffs/**"]
for i, (commit, fixes, count) in enumerate(cases, 1):
    for state in ["deliver", "withdraw"]:
        with TemporaryDirectory() as tmp:
            env = dict(os.environ, GIT_INDEX_FILE=tmp + "/index")
            def git(*args, data=None):
                return check_output(["git", *args], env=env, input=data)
            def patch(c, *paths):
                return git("diff", "--binary", c + "^", c, *paths)
            git("read-tree", "e67a713" if state == "deliver" else candidate)
            before = git("write-tree")
            product = patch(commit, *scope)
            if state == "deliver":
                for c in [commit, *fixes]:
                    git("apply", "--cached", data=patch(c))
            else:
                git("apply", "--cached", "-R", data=product)
                paths = git("diff", "--cached", "--name-only", "-z", candidate)
                assert paths == git("diff", "--name-only", "-z", commit + "^", commit, *scope)
                assert paths.count(b"\0") == count
            root = Path(tmp) / "copy"
            git("checkout-index", "--all", "--prefix=" + str(root) + "/")
            assert (root / f"docs/discussions/handoffs/TASK-129.{i}/development.md").is_file()
            assert list((root / "backlog/tasks").glob(f"task-129.{i} - *.md"))
            added = git("diff", "--name-only", "--diff-filter=A", commit + "^", commit, *scope)
            for path in added.decode().splitlines():
                assert (root / path).is_file() == (state == "deliver")
            run(["pnpm", "install", "--offline", "--frozen-lockfile"], cwd=root, capture_output=True, check=True)
            result = run(["pnpm", "exec", "vp", "test", "run", "--maxWorkers", "1",
                          "tests/docs-drift.test.ts", "-t", "repository docs contain no broken relative Markdown links"],
                         cwd=root, text=True, capture_output=True)
            out = result.stdout + result.stderr
            assert result.returncode == 0 and "1 passed" in out, out
            if state == "deliver":
                for c in reversed([commit, *fixes]):
                    git("apply", "--cached", "-R", data=patch(c))
            else:
                git("apply", "--cached", data=product)
            assert git("write-tree") == before
            print(commit, state, "link OK, restored", before.decode().strip(), flush=True)
CHECK129
```

链接检查核对目标文件是否存在，不核对章节锚点与运行时语义。撤回后手册章节可能一并消失，故保留上表的历史行号。十个临时副本只跑了对应的链接用例，未分别跑整仓验收。

### 旧反例与修复对照

- 父项第一轮终审的脚本在 `68ce554` 上复现五次整提交撤回断链。保留记录时，129.1 和 129.2 仍失败，129.3 至 129.5 均通过。只在旧副本中去掉 129.2 首个失效链接再测，确认另一个失效目标为 `tests/lsp/guard-comparison.test.ts`。修订后可从 `5712b53` 原提交查看两份文件。
- 对照 TASK-129.1 开发记录末尾的脚本。`fd04d96` 中 `pnpm run version-packages` 成功后和单独撤回交付内容后，检查均指向 `.changeset/smart-grapes-occur.md`。`05e1ca1` 在单独应用、升版前、升版后、撤回后 4/4 通过。版本操作只在临时副本执行。
- 本文上方的 `ISOLATED` 反例在不带 `NEXT_FIX` 时仍命中 `final.md` 断链。设置 `NEXT_FIX=05e1ca1` 后通过，两份终审文件均未带入单项副本。原开发退回原因已消除，交初审重新核对。

以下可在本轮候选上复现。前两组特意保留旧版本，预期含上述断链。父终审的脚本会打印旧副本的每次测试退出码，须对照上方结果核查。只从固定历史提交提取旧脚本，避免以后审查追加内容影响范围。

```bash
set -eo pipefail
git show fd04d96:docs/discussions/handoffs/TASK-129/final.md | sed -n '/^python3 - /,/^PY$/p' | bash -e
doc=docs/discussions/handoffs/TASK-129/development.md
unset NEXT_FIX
sed -n '/^python3 <<.ISOLATED./,/^ISOLATED$/p' "$doc" | bash -e
export NEXT_FIX=05e1ca1
sed -n '/^python3 <<.ISOLATED./,/^ISOLATED$/p' "$doc" | bash -e
unset NEXT_FIX
doc=docs/discussions/handoffs/TASK-129.1/development.md
export CHECK_REF=fd04d96
sed -n '/^python3 - /,/^PY$/p' "$doc" | bash -e
unset CHECK_REF
sed -n '/^python3 - /,/^PY$/p' "$doc" | bash -e
```

### 门禁归属、草稿与交回

`05e1ca1` 相对 `c53e855` 的差异仅在 Backlog 和交接目录。核对协调者的低并发整仓日志，`c53e855d464779d4bbff73d1403061a2fba21b6b` 使用 `VP_RUN_CONCURRENCY_LIMIT=1 VITEST_MAX_WORKERS=1 pnpm run verify`，38/38 个任务完成，151 个文件 1,913/1,913 项通过，隔离包、静态检查及生产 Web、API 烟测通过。本轮在 `05e1ca1` 上重建包 7/7，生成物无差异，诊断、守卫与文档专项 3 文件 64/64。上述计数互有重叠。父项本轮只改记录，交付前另查文档格式及 9 项文档回归，未重复整仓和桌面验收。

```bash
git diff --exit-code c53e855 05e1ca1 -- . ':(exclude)backlog/**' ':(exclude)docs/discussions/handoffs/**'
pnpm run build:packages
node scripts/check-generated.mjs
pnpm exec vp test run --maxWorkers 1 packages/statechart-compiler/tests/{diagnostic-codes,lsp/guard-comparison}.test.ts tests/docs-drift.test.ts
pnpm exec vp check --deny-warnings docs/discussions/handoffs/TASK-129/development.md tests/docs-drift.test.ts
pnpm exec vp test run --maxWorkers 1 tests/docs-drift.test.ts
pnpm --silent dlx backlog.md@1.57.4 draft view DRAFT-37 --plain
```

已回读 TASK-129.3 转出的 `DRAFT-37`（`b9b67fa`）。带默认体守卫在结构层仍提示 `IMPLEMENTATION_REQUIRED`，可能导致宿主误要求回调。按 `contracts.slots` 的 `optional` 决定是否提供守卫。退款示例在 Live 和生成 Actor 上均验证省略绑定得到 `Approved done`，覆盖 `fast` 为 `false` 得到 `Review done`。是否改报投影受限，或沿用原码并澄清可省略性，仍待评估 CLI、浏览器和 MCP 兼容性。该草稿独立于本轮交接修订。

请下一棒分别复核旧反例和本轮候选，并在恢复补丁前核实五个撤回状态。单项交付时还应确认没有借入终审文件。若保留历史时出现断链、撤回范围超出表列文件，或恢复后树不一致，请附输入提交和失败输出退回。AC 2 的行为证据沿用第一轮，父项与两个返工子项仍待独立初审及新的隔离终审。
