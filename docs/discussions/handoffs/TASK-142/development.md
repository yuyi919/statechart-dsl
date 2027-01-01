# TASK-142 开发记录

我是本项开发者，起点为 `ea18558eea8e026d86d847d4783fc404d7d0e38a`。已用 Backlog CLI 确认前置 TASK-132 完成。范围限于 LSP 的可选宿主契约、编辑器接线、对应测试和文档，沿用既有语言与进程内准入规则。

## 第一轮计划

1. 确认按工作区和文件选择纯数据契约的入口。无配置保留原有诊断，坏配置可定位，全程不加载工作区代码。
2. 先用真实协议会话重现缺口，再验证未保存编辑、撤销、契约切换、工作区切换及清除。覆盖跨根隔离、并发构建或取消。
3. 对照同一源码与契约的进程内静态结果，核实错误码、范围和类型等价。补充用户说明，检查构建、类型、专项回归及模块边界，记录复现入口与限制。整仓门禁和独立复验由后续阶段完成。

## 第一轮实现和证据

本轮三条验收均有开发实证，交独立初审。Backlog 保持 In Progress，未勾选验收项。

### AC 1 · 工作区、文件和配置错误

- 在 [扩展清单](../../../../apps/vscode/package.json) 注册资源级 `statechart.hostContracts`，值为 `[{ "file": "models/policy.sc", "contract": { "initial": "Ready" } }]`。默认空数组。文件路径相对当前工作区文件夹，精确匹配，嵌套时使用最内层。配置和复现实例见[用户说明](../../../VSCODE.md#按文件检查宿主契约)。
- [选择器](../../../../packages/statechart-compiler/src/lsp/configuration.ts) 和 [契约数据检查](../../../../packages/statechart-compiler/src/runtime/contracts/data.ts) 只读取 JSON 字段。能力名和策略名取自已有定义。未知字段、形状错误或同一路径重复声明返回 `host-contract-config`。LSP 取回的是设置值，没有设置文件字符位置，因此在模型起点标出错误并列出完整的设置项路径。无法确定目标的条目在该根下打开的模型中提示，其他有效项继续工作。
- [配置测试](../../../../packages/statechart-compiler/tests/lsp/host-configuration.test.ts) 29 项覆盖四组槽位、服务、能力、事件和规则表，检查错误字段、路径边界、特殊键与同级有效项。协议测试写入一个如果被执行就会创建标记文件的合成脚本，把路径作为契约值后收到结构错误，标记文件不存在。没有客户端配置能力、没有根、没有匹配文件时保留语言检查。

### AC 2 · 更新和隔离

- [LSP 适配器](../../../../packages/statechart-compiler/src/lsp/host-contracts.ts) 在每条连接内按文件夹 URI 缓存获取结果。只从带作用域的请求取值。配置通知即使带空值或全局设置也会重新按根读取。读失败后允许后续编辑重试。加载、校验与发送分别检查当前工作，编辑、关闭、重开、配置变化和根目录增删都会使旧结果失效。
- [初始化](../../../../packages/statechart-compiler/src/language/workspace/configuration.ts) 区分读取配置和动态注册能力。文件夹变化采用静态声明。开发中补测时，仅读客户端曾收到两个动态注册请求，配置读取失败后下一次编辑还沿用了失败结果。修复后仅读客户端无动态注册请求，失败后一次编辑即恢复。
- [协议测试](../../../../packages/statechart-compiler/tests/lsp/host-contracts.test.ts) 通过 `vscode-languageserver/node` 的客户端与真实 stdio 子进程通信。覆盖双根同名文件、带空格的中文路径、嵌套根移除回退、无根、`rootUri`、未落盘的增量修改和撤销、截断源码、关闭后以相同版本重开、旧配置延迟返回、配置移除和连续全量编辑。每次会话发送 `shutdown` 和 `exit`，确认子进程正常退出。
- [桌面探针](../../../../scripts/vscode-host-contracts.cjs) 在未信任的双根工作区用真实设置接口更新两份契约，分别收到 `host-initial` 和 `host-slot`。改类型和撤销期间磁盘不变。错误的 `guards.enabled.optional` 可定位，删除设置后两边均清除。普通桌面探针另测语言服务重启、48 个模型的格式化、独立安装和窗口重载。

### AC 3 · 进程内一致性和并发

- 改动前构建基线并运行协议文件的首例，结果 0/1。相同模型与契约在进程内给出 2 个 `host-capability` 和 1 个 `host-service`，LSP 发布空列表。改动后逐项比较级别、错误码、消息和起止位置。动作参数前放入非 BMP 字符核对 UTF-16 列。重复联合、联合换序、括号和数组等价写法通过，非等价改动定位到参数类型。
- 复用 `validateStatechartSource`，只在模块无语言错误时对选中的当前文本追加单机错误。保留模块警告，避免重复。额外覆盖 `host-signature`、`host-ruleset`、空文件和多机的 `host-machine-count`，以及模块内能解析但独立文件缺少的类型。宿主检查不修改 Langium 文档上的原始诊断，也不进入快速修复的预检。
- [装配入口](../../../../packages/statechart-compiler/src/language/main.ts) 把配置和发布放在宿主层 `src/lsp/`，在现有分层矩阵中标明归属。语言层不导入运行时。读取设置和单机校验不占用模块写锁。协议实测在读取配置未返回时仍可查询符号，连续编辑到第 11 版，旧配置在新结果发布后才返回，第 12 版仍只收到当前配置的结果。

## 复现与计数

在仓库根目录用 Bash 执行。实测 Linux x64、Node 26.15.0、pnpm 12.29.0、Vite+ 1.10.0、Langium 4.5.0。

```bash
pnpm install --frozen-lockfile
pnpm run build:packages
pnpm --dir apps/vscode run vsix
unzip -l apps/vscode/stateclause.vsix
pnpm exec tsc -p packages/statechart-compiler --noEmit
pnpm exec tsc -p apps/vscode --noEmit
pnpm exec vp run audit:boundaries
pnpm exec vp test run --maxWorkers=1 packages/statechart-compiler/tests/lsp packages/statechart-compiler/tests/runtime/{host-bindings,host-contract,host-slots,workspace}.test.ts packages/statechart-compiler/tests/{editor-feedback,symbol-editor,completion,completion-context,diagnostic-codes,diagnostic-targets,code-actions,error-binding,formatter,formatter-models,skill,guard-editor,live-machine,outline-contracts,operation-contract}.test.ts tests/docs-drift.test.ts tests/architecture tests/workspace.test.ts
pnpm exec vp test run --maxWorkers=1 packages/statechart-compiler/tests/{browser-runtime,live-machine-differential}.test.ts packages/statechart-compiler/tests/lsp/host-configuration.test.ts
pnpm exec vp test run --maxWorkers=1 packages/statechart-compiler/tests/lsp/host-contracts.test.ts --reporter=verbose
pnpm exec vp check .agents/module-boundaries/boundaries.config.json .changeset/wild-mugs-behave.md apps/vscode/package.json packages/statechart-compiler/src/language/main.ts packages/statechart-compiler/src/lsp/{configuration,host-contracts}.ts packages/statechart-compiler/src/runtime/contracts/{capabilities,data}.ts packages/statechart-compiler/tests/lsp/{host-contracts,host-configuration}.test.ts scripts/{vscode-host-contracts.cjs,smoke-vscode.mjs,vscode-host.cjs} packages/statechart-compiler/src/language/{statechart-module,workspace/configuration}.ts docs/{VSCODE,ARCHITECTURE}.md apps/vscode/README.md packages/statechart-compiler/README.md docs/discussions/handoffs/TASK-142/development.md
pnpm run changeset status --since ea18558 --verbose
git diff --check ea18558
```

- 共享包构建 7/7，扩展与 VSIX 构建 5/5，压缩包共 9 项。两项类型检查、定向 `vp check` 和 `git diff --check` 通过。模块粗筛 341 文件、903 条边，21 项存量，新增与过期均为 0。通过 Changesets CLI 记录编译器和扩展各自的 minor 变更。
- 专项回归 26 文件 466/466，另跑浏览器、动态对照和配置 3 文件 48/48。后者与前者有重复。协议测试增加保留警告与正常退出断言后再跑 8/8。新增配置测试与协议测试合计 37 项。
- 桌面按[复现实验](../../../VSCODE.md#复现实验)执行。Linux 使用 Xvfb 与官方 VS Code 1.151.1，扩展宿主 Node 24.22.3。临时目录过长会超过 Linux 的套接字长度限制，改用短路径后通过。容器中的启动命令见下，替换本机安装路径。

```bash
xvfb-run -a node scripts/smoke-vscode.mjs /opt/VSCode-linux-x64/code --no-sandbox
```

### 制品单独复验

以下在仓库根另用 Python 3 建临时副本，只替换协议测试中启动的服务器路径。按包清单复制编译器及运行依赖后通过 8/8，解出 VSIX 中的服务入口后也通过 8/8。客户端和对照用的静态 API 仍使用测试环境。

```bash
mkdir -p .nsh
python3 - <<'PY'
from pathlib import Path
from subprocess import run
from tempfile import TemporaryDirectory, NamedTemporaryFile
from zipfile import ZipFile
tests=Path("packages/statechart-compiler/tests/lsp")
source=(tests/"host-contracts.test.ts").read_text()
with TemporaryDirectory(dir=".nsh") as temp:
    stage=Path(temp).resolve()
    run(["node","--input-type=module","-e",'import {stageCompiler} from "./scripts/smoke-compiler.mjs";stageCompiler(process.argv[1])',stage],check=True)
    with ZipFile("apps/vscode/stateclause.vsix") as archive:
        archive.extract("extension/dist/server.mjs", stage)
    for server in ["node_modules/@stateclause/compiler/dist/language/main.mjs", "extension/dist/server.mjs"]:
        test=source.replace('join(import.meta.dirname, "../../dist/language/main.mjs")','"'+str(stage/server)+'"')
        assert test != source
        print(server,flush=True)
        with NamedTemporaryFile(dir=tests,suffix=".test.ts",mode="w") as probe:
            probe.write(test)
            probe.flush()
            run(["pnpm","exec","vp","test","run","--maxWorkers=1",probe.name],check=True)
PY
```

## 边界及下一棒核实

仅对工作区中的已打开本地模型按文件启用。选中的文件遵守既有独立单机要求。未增加契约脚本、外部配置文件加载、模式匹配或新语言语义。选择独立校验会为启用的文件增加一次内存解析，换取与进程内入口一致的单机边界。Windows、macOS 桌面未实测。整仓门禁由协调阶段排队。请初审独立核实根目录嵌套和替换、坏配置与普通诊断共存、关闭重开后迟到的配置响应，以及不支持动态注册的客户端。
