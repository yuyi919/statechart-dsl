# TASK-129.1 开发交接 · 空括号和 assign 解析诊断

本项以 `e67a713` 为基线。原开发提交为 `278eabe4d54a4e8d4cc8686413e1834c6f653fad`。任务保持 `In Progress`，三个验收项均留给最终隔离审查。接手时请先确认两点，修正提示能否让使用者定位原文并写出合法模型，以及过滤级联报错后还有没有被误删的独立错误。

## 基线与修改

旧版的 `actors { fetch(): Promise<number> }` 和 `invoke fetch()` 只指向右括号，分别给出 538、1,253 个字符的候选列表。字段之间漏逗号时，旧版提示需要右花括号。记录字面量的右花括号还会提前结束状态，导致后面的 `final Done` 被丢弃，已有的 `-> Done` 也会被报为无法解析。先跑新回归的初版，在旧实现上 2 项失败、8 项通过。

- [文档校验器](../../../../packages/statechart-compiler/src/language/statechart-document-validator.ts)只在已有解析错误时检查词元和前一个已消费叶节点的归属。以此区分声明、调用、构造器和赋值，避免把注释或字符串当作分界。新诊断都保留 Langium 的 `parsing-error` 分类。
- 缺逗号时分别重解析前一个值和后一个字段名，避免把未闭合的调用当作第二次赋值。记录字面量用词元配对花括号。仅在独立副本中以等长占位值替换记录，全文能重新解析后才去除原始解析级联。原文中未解析的转移目标还须在副本的相同偏移、相同引用名上，按现有状态作用域确实可解析，才能去掉该条引用错误。副本不入工作区，原文和语法树不变。
- [测试](../../../../packages/statechart-compiler/tests/diagnostic-codes.test.ts)的 `parserCases` 使用 `«…»` 标出完整错误范围。运行前移除标记，同一份源码分别传入构建后的 CLI、浏览器 API 和 Langium。CLI 和浏览器按 UTF-16 从 1 计行列，LSP 从 0 起，均不含终点。每个单错样本恰有一个错误，且消息不含原始候选列表。
- [语法手册](../../../DSL-SYNTAX.md#9-常见报错速查)新增五条诊断说明。Changeset `.changeset/smart-grapes-occur.md` 记录编译器和内嵌语言服务扩展的 patch。版本更新后可运行 `git show 278eabe:.changeset/smart-grapes-occur.md` 查阅原文。文法、生成物和执行语义均不变。

## 验收对照

| 验收项 | 输入与应选中的片段                                                              | 预期与实测                                                                                                     |
| ------ | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| 1      | `fetch(): Promise<number>` 的 `()`，以及动作、守卫、事件、具名延迟的空括号      | `empty-host-parameters`，改作 `fetch: Promise<number>` 等无括号声明                                            |
| 1      | `invoke fetch()`、`[guard ready()]`、`/ audit()` 的括号对，包括其中的换行和注释 | `empty-host-arguments`。无参写 `invoke fetch { onDone -> Done }`、`[guard ready]`、`/ audit`，有参时传入所需值 |
| 2      | `assign { a = 1 b = ctx.a }` 中的 `b`                                           | `missing-assign-comma`，在 `b` 前补逗号                                                                        |
| 2      | `profile.score = 5`、`ctx.profile.score = 5` 的整个左侧路径                     | `nested-assign-target`。左侧只能写顶层字段名，事件携带完整值时可写 `profile = event.profile`                   |
| 2      | `profile = { score: 1 }` 的整个右侧记录，含多层花括号和字符串的对照             | `assign-record-literal`，提示使用已有记录。字面量未闭合时只指向起始花括号                                      |
| 2、3   | 无参和有参宿主、多字段赋值、`Timeout()`、`invoke run: Child()`                  | 5 个正例零诊断。另以方括号内直接比较为反例，仍精确选中 `==`，保留 `transition-guard-comparison` 和两种替代建议 |

## 复验

在仓库根使用 Node 26.15.0、pnpm 12.29.0、Vite+ 1.10.0。初次检出先执行 `pnpm install --frozen-lockfile`，本次复用了离线缓存。以下为 Bash 命令。

```bash
pnpm --silent dlx backlog.md@1.57.4 task view TASK-129.1 --plain
pnpm run build:packages
pnpm exec vp run audit:boundaries
pnpm exec vp test run packages/statechart-compiler/tests/{diagnostic-codes,diagnostic-targets,editor-feedback,code-actions,numeric-editor,count-editor,live-machine,guard-editor,child-validation,io-ir,error-binding,formatter,control-validation}.test.ts tests/architecture tests/workspace.test.ts
pnpm exec vp test run tests/docs-drift.test.ts
pnpm exec vp check --deny-warnings packages/statechart-compiler/src/language/statechart-document-validator.ts packages/statechart-compiler/tests/diagnostic-codes.test.ts docs/DSL-SYNTAX.md .changeset/smart-grapes-occur.md
pnpm run changeset status --since=e67a713 --verbose
```

构建 7/7 成功。模块检查无新增和过期项。专项及架构检查 15 文件 304 项、文档检查 1 文件 8 项，合计 312 项通过。格式、类型和 lint 无报错或警告。当前检出没有本地 `master`，Changesets 的默认分支探测发出警告，指定 `e67a713` 后确认两个包均为 patch。

额外用本机 Playwright 启动离线 Chromium 156.0.8078.79，逐条比对上述测试表的 21 份模型，16 个反例和 5 个正例的诊断数组与 CLI 一致。复验这一附加步骤需本机有可用的 Playwright 和 Chromium。以下脚本只读取本仓可信测试表，在临时目录打包，结束即清理。

```bash
node --input-type=module <<'JS'
import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import { basename, join } from "node:path"
import { pathToFileURL } from "node:url"
import { Rolldown } from "vite-plus/pack"
const { chromium } = createRequire(import.meta.url)("playwright")
const dir = mkdtempSync(join(process.cwd(), ".parser-probe-"))
try {
  const text = readFileSync("packages/statechart-compiler/tests/diagnostic-codes.test.ts", "utf8")
  const fixture = text.slice(text.indexOf("const host = "), text.indexOf('test("transition parser diagnostics'))
  const cases = join(dir, "cases.mts")
  writeFileSync(cases, fixture + "\nexport { parserCases }\n")
  const { parserCases } = await import(pathToFileURL(cases).href)
  const inputs = parserCases.map(([s], i) => s.replace(/machine (Host|Patch) /, `machine $1${i} `).replace(/[«»]/g, ""))
  inputs.forEach((s, i) => writeFileSync(join(dir, `case-${i}.sc`), s))
  const cli = spawnSync(process.execPath, ["packages/statechart-compiler/dist/cli/main.mjs", "validate", dir, "--json"], { encoding: "utf8" })
  assert.equal(cli.status, 1)
  const { files } = JSON.parse(cli.stdout)
  const expected = inputs.map((s, i) => files.find(f => basename(f.file) === `case-${i}.sc`).diagnostics)
  const build = await Rolldown.rolldown({ input: "packages/statechart-compiler/dist/browser.mjs", platform: "browser" })
  const path = join(dir, "compiler.js")
  try { await build.write({ file: path, format: "iife", name: "StateClause", minify: true }) }
  finally { await build.close() }
  const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", headless: true })
  try {
    const page = await browser.newPage({ offline: true })
    await page.addScriptTag({ path })
    const actual = await page.evaluate(async inputs => {
      const result = []
      for (const source of inputs) result.push((await StateClause.validateStatechartSource(source)).diagnostics)
      return result
    }, inputs)
    assert.deepEqual(actual, expected)
    console.log(browser.version(), inputs.length, "models matched")
  } finally { await browser.close() }
} finally { rmSync(dir, { recursive: true, force: true }) }
JS
```

## 交接边界

不自动修复或推断业务字段。多处语法错误并存时，若无法用副本证明级联就保留原始诊断，修正首处后需重新校验。请把真实缺失的 `-> Missing` 与误丢的 `-> Done` 并排复核，并检查不完整调用、规则分臂和守卫比较。未运行桌面 VSIX 或整仓验收，整仓检查由协调者在合并后执行。若范围、证据或复现步骤不符，请按此子项退回。

## 第二轮开发 · 版本消费和独立撤回

本项和父项的终审指出，交接记录曾直接链接一次性的 Changeset。裁决原文可用 `git show fd04d96:docs/discussions/handoffs/TASK-129.1/final.md` 和 `git show fd04d96:docs/discussions/handoffs/TASK-129/final.md` 查看。复验起点为 `fd04d9683b168300f0cb1d0bc067eeb5e4857ef6`。本轮将该链接改为代码格式的路径，固定原开发提交号。原提交中的功能、测试、手册和 Changeset 均未改动。上面的命令记录第一轮环境，含 Changeset 的静态检查可在原提交上重跑。无需在版本更新后恢复已消费的文件。

三个临时副本分别模拟单项应用、[正式版本更新](../../../release.md#正式发版)和单独撤回。单项应用从 `e67a713` 取 `278eabe` 及本记录的修订，不引入后来的审查文件。初次试验曾因链接 `final.md` 失败，故终审记录也用固定提交查阅。单独撤回只对 `278eabe` 中的校验器、测试、手册与 Changeset 反向应用补丁，保留 Backlog 和全部交接历史。先对撤回后的实际文件运行链接检查，之后再向临时索引恢复补丁并比较树。不要直接撤回包含历史记录的完整提交。

| 临时副本内的状态                             | 退回起点 `fd04d96` | 本轮修订后 |
| -------------------------------------------- | ------------------ | ---------- |
| 共同基线上单独应用本项及对应的开发记录       | 通过               | 通过       |
| 版本更新前，Changeset 在场                   | 通过               | 通过       |
| `pnpm run version-packages` 成功，文件已消费 | 本项开发记录断链   | 通过       |
| 仅撤回本项的四个交付文件，保留任务与交接记录 | 同一断链           | 通过       |

在包含本次修订且尚未消费 Changeset 的候选根目录执行。需要 Python 3、Git 和本仓锁定依赖的离线缓存。默认核对 `HEAD`，复现旧反例时先设置 `export CHECK_REF=fd04d96`，之后用 `unset CHECK_REF` 恢复默认。反例只有命中特定断链才算复现成功。

```bash
python3 - <<'PY'
import os, subprocess, tempfile
from pathlib import Path
ref = os.environ.get("CHECK_REF", "HEAD")
patch = subprocess.check_output(["git", "diff", "--binary", "278eabe^", "278eabe"])
skip = ["--exclude=backlog/*", "--exclude=docs/discussions/handoffs/*"]
name = ".changeset/smart-grapes-occur.md"
link = "repository docs contain no broken relative Markdown links"
doc = "docs/discussions/handoffs/TASK-129.1/development.md"
for mode in ["standalone", "version", "rollback"]:
    with tempfile.TemporaryDirectory() as tmp:
        folder = Path(tmp) / "copy"
        folder.mkdir()
        env = dict(os.environ, GIT_INDEX_FILE=tmp + "/index")
        def git(*args, data=None):
            return subprocess.check_output(["git", *args], input=data, env=env)
        def pnpm(*args, broken=False):
            r = subprocess.run(["pnpm", *args], cwd=folder, capture_output=True, text=True)
            out = r.stdout + r.stderr
            if broken:
                assert r.returncode == 1 and "TASK-129.1/development.md has broken link" in out and name in out, out
            else:
                assert r.returncode == 0, out
            print(mode, args[0], r.returncode, [line for line in out.splitlines()
                  if "AssertionError:" in line or "Tests  " in line], flush=True)
        if mode == "standalone":
            git("read-tree", "e67a713")
            git("apply", "--cached", data=patch)
            change = git("diff", "278eabe", ref, "--", doc)
            if change:
                git("apply", "--cached", data=change)
        else:
            git("read-tree", ref)
        if mode == "rollback":
            git("apply", "--cached", "-R", *skip, data=patch)
            assert len(git("diff", "--cached", "--name-only", ref).splitlines()) == 4
        git("checkout-index", "--all", "--prefix=" + str(folder) + "/")
        pnpm("install", "--offline", "--frozen-lockfile")
        test = ["exec", "vp", "test", "run", "--maxWorkers", "1", "tests/docs-drift.test.ts", "-t", link]
        if mode == "standalone":
            pnpm(*test)
            continue
        if mode == "version":
            assert (folder / name).exists()
            pnpm(*test)
            pnpm("run", "version-packages")
        assert not (folder / name).exists()
        assert (folder / doc).exists()
        assert list((folder / "backlog/tasks").glob("task-129.1 - *.md"))
        pnpm(*test, broken=ref == "fd04d96")
        if mode == "rollback":
            git("apply", "--cached", *skip, data=patch)
            assert git("write-tree") == git("rev-parse", ref + "^{tree}")
            print("restored", git("write-tree").decode().strip())
PY
```

Linux、Node 26.15.0、pnpm 12.29.0、Vite+ 1.10.0。上述四种状态各选中 1 项链接检查，旧副本两次失败均指向 `.changeset/smart-grapes-occur.md`。修订后四次通过，撤回后恢复的树与候选相同。另在原工作树运行 `pnpm exec vp test run --maxWorkers 1 tests/docs-drift.test.ts`，9/9 通过。仅在临时副本内升版，没有发布或改动工作树版本和锁文件。诊断行为沿用首轮证据，未在撤回版本重跑功能验收。请初审独立核对两个中间状态，再转隔离终审。
