# TASK-129.2 开发交接 · 比较守卫 Quick Fix

## 任务、起点与验证计划

本轮由开发者负责。共同基线 `e67a713`，工作树起点 `04cf35f`。先前两项提交是独立的文档和文档回归，提取谓词不依赖它们。开发提交保留 In Progress，两个 AC 留给隔离终审。

沿用 [ADR 0021](../../../adr/0021-pure-predicates.md) 和已有 `transition-guard-comparison` 诊断，仅在编辑器建议提取带类型形参的本机纯谓词。先对照未提供编辑的基线，验证实际应用、反例拒绝和同目录缓冲时序，再检查其他编辑器功能、构建和真实桌面宿主。不改变文法、诊断、CLI 校验范围、运行时或宿主签名。

## 实现与审查入口

下列源码均在 `packages/statechart-compiler/src/language/`。

- [statechart-code-actions.ts](../../../../packages/statechart-compiler/src/language/statechart-code-actions.ts) 复用原有请求范围、当前服务端诊断、版本和目录快照检查。新分支在通用的语法错误拒绝条件前处理，客户端传回的 `data` 不决定编辑。
- `quick-fixes/guard-comparison.ts` 中的 `guardComparisonFix` 只产生候选。Langium 恢复树可能丢掉运算符和整个右侧，故用词法单元检查两条完整直接路径，并要求两个方括号指向同一条直接事件转移。只读唯一事件和本机上下文的同类标量声明。按运算符选固定名字，本机词元已有该名就拒绝，避免把别处未解析的调用一并改绑。注释和字符串内的同拼写不会占用名字。
- [editor-preview.ts](../../../../packages/statechart-compiler/src/language/editor-preview.ts) 的恢复路径允许替换解析器丢弃的文本。任何已识别词元（含注释）与替换范围相交均拒绝，已解析引用仍逐一核对平移后的声明身份。普通 F2 和非恢复态检查保持原样。[quick-fix-preview.ts](../../../../packages/statechart-compiler/src/language/quick-fix-preview.ts) 继续用当前目录所有相关缓冲完整重建，拒绝新错误、绑定变化和预检期间过期的请求。
- [使用说明](../../../VSCODE.md#快速修复)、扩展 README 及两个包的 minor Changeset 记录了用户侧改动。没有生成文件变化。

## 正反例与排查线索

- **AC 1**。见 Langium 测试 `packages/statechart-compiler/tests/lsp/guard-comparison.test.ts` 的 `source`。在 `on OPEN [event.generation == ctx.generation] -> Open` 的运算符请求快速修复，操作名为 `Extract comparison into predicate 'same'`。同一版本的四处编辑在 `initial` 前插入 `predicate same(a: number, b: number) { a == b }`、给左端加调用开头、把比较符改为逗号、在右端加右括号。应用后守卫是 `[same(event.generation, ctx.generation)]`，重新解析和校验无错误。上下文为 1 时实际发送 2 仍为 Locked，再发 1 到达 Open。反向字段顺序覆盖六种运算符，保持源码顺序。
- **AC 2**。测试按原文比较已有谓词、`guard`、`ruleset`、注释、UTF-16 和 CRLF。反例覆盖组合短路、连续运算、多个触发器、缺字段、类型不确定、错误上下文、重复声明、已有同名调用、残缺文档和同目录未保存构造器冲突。另用合法但覆盖已解析词元的候选验证恢复预检拒绝。桌面探针 [checkDiagnostics](../../../../scripts/vscode-host.cjs) 对未保存文档实际应用四处编辑、检查完整文本与诊断、拒绝同名宿主，并在放弃更改后检查磁盘未变。
- **开发回归**。初版 39 项中 8 项因没有候选失败，31 个拒绝用例通过。接入提取后全部通过。另加注释用例暴露了声明插在 `initial` 与说明注释之间及跨行比较缩进丢失，改为在独立的前导注释之前插入，并仅去掉运算符前非行首的水平空格。

## 复现命令

Linux x64、Node 26.15.0、pnpm 12.29.0、Langium 4.5.0、VS Code 1.151.1（扩展宿主 Node 24.22.3）。以下在仓库根用 Bash 执行。桌面命令中将可执行文件路径替换为实际安装路径。无图形会话时使用 Xvfb。只测试本地开发与隔离安装，不需要账号。

```bash
pnpm install --frozen-lockfile
pnpm run build:packages
pnpm --dir apps/vscode run vsix
unzip -l apps/vscode/stateclause.vsix
pnpm exec vp run audit:boundaries
pnpm exec tsc -p packages/statechart-compiler --noEmit
pnpm exec vp check packages/statechart-compiler/src/language/{editor-preview,statechart-code-actions,quick-fixes/guard-comparison}.ts packages/statechart-compiler/tests/lsp/guard-comparison.test.ts scripts/vscode-host.cjs apps/vscode/README.md docs/VSCODE.md .changeset/stale-chefs-tie.md
pnpm run changeset status --since e67a713 --verbose
pnpm exec vp test run --maxWorkers 1 packages/statechart-compiler/tests/{lsp/guard-comparison,lsp/workspace-phase,editor-feedback,symbol-editor,completion,completion-context,diagnostic-codes,diagnostic-targets,code-actions,error-binding,formatter,formatter-models,skill,guard-editor,guard-validation,predicate,predicate-actor,live-machine}.test.ts tests/docs-drift.test.ts tests/architecture tests/workspace.test.ts
xvfb-run -a node scripts/smoke-vscode.mjs /opt/VSCode-linux-x64/code
```

## 开发实测

- 依赖利用锁定的离线缓存安装。包构建 7/7，VSIX 构建 5/5，安装包共 9 项。编译器 `tsc`、定向 `vp check` 和结构检查通过。结构粗筛 327 文件、865 条边、21 项存量，新增和过期均为 0。Changeset 由 CLI 写入，暂存后核对两个包均为 minor。
- VS Code Linux 开发宿主、独立安装、窗口重载均通过。诊断报告含两次 `transition-guard-comparison` 和一次提取操作，代表可用操作与重名拒绝。开发宿主还通过 48 个模型的格式化探针与语言服务重启验证。运行时使用下载到本工作树临时缓存的官方 VS Code 1.151.1 及本地 Xvfb，不依赖日常配置。
- 专项回归 21 文件 445/445 通过，含新增 44 项。单独重跑 `pnpm exec vp test run --maxWorkers 1 packages/statechart-compiler/tests/lsp/guard-comparison.test.ts tests/docs-drift.test.ts`，2 文件 53/53 通过。

## 范围限制

只处理本机有 `initial`、当前文档只有这一处错误、整个守卫是单事件的 `event` 和 `ctx` 两字段直接比较，且双方直接声明为同一种 `number`、`string` 或 `boolean`。布尔值只支持判等或判异。别名、嵌套字段、共享事件、复合条件、需要另选名字等情况留给作者手动提取。本机已有同拼写的标识符时保守拒绝，可能少给建议。独立审查请特别检查是否会在其他作用域插入声明或据截断语法树改写条件。未做 Windows 和 macOS 桌面验证，整仓门禁由整合阶段负责。

## 第二轮开发 · 独立撤回后的记录核验

起点 `fd04d9683b168300f0cb1d0bc067eeb5e4857ef6`。第一轮初审通过，终审在汇合补验后改判退回，见[本项终审](final.md)和[父项终审](../TASK-129/final.md)。产品证据仍有效。此轮仅修订本项交接与任务记录，交回独立初审，不改产品、测试、检查规则或其他审查记录。

**失败对照**　用下列临时索引步骤对起点单独撤回 `5712b53` 的交付内容，保留任务及交接历史。`tests/docs-drift.test.ts` 第 56 行首先报实现文件断链。只在副本中把第一条链接改成行内代码再跑，同一断言报测试文件断链。两次均为 1 项失败、8 项跳过，两个目标均已实际撤回。

**修订**　上方两处改用行内路径。原提交的实现入口在第 64 行，测试夹具在第 11 行，编辑器手册的「快速修复」从第 99 行开始，比较示例在第 103 行。撤回后可从仓库根按原提交查看，毋须还原文件。

```bash
git show 5712b53:packages/statechart-compiler/src/language/quick-fixes/guard-comparison.ts
git show 5712b53:packages/statechart-compiler/tests/lsp/guard-comparison.test.ts
git show 5712b53:docs/VSCODE.md
```

**独立复验**　检出本轮交付候选并在仓库根完成锁定安装后运行。脚本默认取 `HEAD`，先检查普通工作树，再检查只撤回本项的临时副本，最后在临时索引中重放补丁并比较 Git 树。副本安装依赖本地 pnpm 缓存。请在重放补丁前核实两个目标均不存在，任务记录和开发记录仍在。

```bash
python3 - <<'PY'
from pathlib import Path
from subprocess import check_output, run
from tempfile import TemporaryDirectory
import os

candidate = os.environ.get("CANDIDATE", "HEAD")
test = ["pnpm", "exec", "vp", "test", "run", "--maxWorkers", "1", "tests/docs-drift.test.ts",
        "-t", "repository docs contain no broken relative Markdown links"]
run(test, check=True)
with TemporaryDirectory(dir=Path.cwd()) as copy:
    env = dict(os.environ, GIT_INDEX_FILE=copy + "/index")
    def git(*args, patch=None):
        return check_output(["git", *args], env=env, input=patch)
    git("read-tree", candidate)
    delta = git("diff", "--binary", "5712b53^", "5712b53")
    keep = ["--exclude=backlog/*", "--exclude=docs/discussions/handoffs/*"]
    git("apply", "-R", "--cached", *keep, patch=delta)
    git("checkout-index", "--all", "--prefix=" + copy + "/")
    root = Path(copy)
    assert (root / "docs/discussions/handoffs/TASK-129.2/development.md").is_file()
    assert list((root / "backlog/tasks").glob("task-129.2 -*"))
    assert not (root / "packages/statechart-compiler/src/language/quick-fixes/guard-comparison.ts").exists()
    assert not (root / "packages/statechart-compiler/tests/lsp/guard-comparison.test.ts").exists()
    run(["pnpm", "install", "--offline", "--frozen-lockfile"], cwd=copy, check=True)
    run(test, cwd=copy, check=True)
    git("apply", "--cached", *keep, patch=delta)
    assert git("write-tree") == git("rev-parse", candidate + "^{tree}")
PY
```

**本轮实测**　普通状态和单项撤回状态下，链接测试各 1/1，重放后 Git 树与起始候选一致。普通状态另跑 `pnpm exec vp test run --maxWorkers 1 packages/statechart-compiler/tests/lsp/guard-comparison.test.ts tests/docs-drift.test.ts`，2 文件 53/53 通过，包含同一个链接测试。沿用首轮 VS Code 宿主与构建验证，未重跑其他子项或整仓门禁。
