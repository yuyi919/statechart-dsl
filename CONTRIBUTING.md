# 开发与验证

使用 `.node-version` 与 `packageManager` 固定环境。只维护一个 pnpm lockfile。推送与 PR 的验证流程不发布、不部署。编译器 Beta 仅通过 [手动发布流程](docs/release.md#发布编译器-beta) 上传。

```sh
pnpm install --frozen-lockfile
pnpm run verify
```

- `verify` 在本地和 CI 走[同一任务图](docs/TASKS.md)，不发布也不部署。
- 静态检查从根运行 `vp check`，设置、格式及测试收集集中在根 Vite 配置；各包以自己的 `tsconfig.json` 继承 `tsconfig.base.json`。
- `test` 运行 Vitest 测试，并校验包的配置、依赖方向、循环、公开入口与 Node/共享源码边界。
- 新增文件、拆分模块或调整依赖时，先看[源码分层](docs/ARCHITECTURE.md#源码分层)。运行 `pnpm exec vp run audit:boundaries` 核对[本地配置和存量](.agents/module-boundaries/profile.md)，再以 `pnpm exec vp test run tests/architecture tests/workspace.test.ts` 检查包内分层和跨包导入。
- `build` 通过 `vp run -r build:unit` 按工作区依赖先构建共享包，再构建应用。浏览器用 `vp build`、Node 应用用 `vp pack`；共享包统一使用自身 Vite 配置中的 `pack`，默认 `unbundle: true` 并生成声明。
- `test:packages` 在临时目录按清单复制制品、编译器资源与运行依赖，无工作区源码或链接。验证 JS、声明、推理查询、编译生成、禁用动态代码生成的浏览器打包、动态机器与规则回放、CLI JSON、LSP 和 MCP。负例在临时副本逐项移除入口和指南，并注入间接 Node 内置依赖。
- `test:production` 把两份制品复制到无工作区、无依赖目录的临时位置，用真实 Node 进程验证 HTML、JS/CSS MIME、HTTP 正反例和关闭。
- `.gitattributes` 在 Windows 检出时也保留文本 LF；不复写 Vite+ 已有的 LF 默认值。LF 文件提交前保持 `pnpm exec vp fmt --check` 通过。
- 维护工作区流程时先读仓内 [Vite+ Skill](.agents/skills/vite-plus-workflow/SKILL.md)。确认 `vp` 的内置命令与命名任务，以及命令实际运行的包目录。

## 版本与分发

涉及编译器或扩展的用户可见变更，在根目录运行 `pnpm run changeset` 并随 PR 提交记录。版本、日志、npm 预演与 VSIX 分发见[发布指南](docs/release.md)。

## 生成物与手工资产

### 由工具写入

在仓库根运行下列命令。修改输入或生成器，核对并提交受版本控制的产物差异。禁止手改生成文件或摘要。

| 受管路径或字段                                                                                         | 输入与刷新方式                                                                                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/statechart-compiler/` 下的 `src/language/generated/*`、`syntaxes/statechart.tmLanguage.json` | 修改 [文法](packages/statechart-compiler/src/language/statechart.langium) 或 [Langium 配置](packages/statechart-compiler/langium-config.json)，运行 `pnpm exec vp run '@stateclause/compiler#langium:generate'` |
| `package.json` 的 `exports` 字段（仅限 `exports.enabled: true`）                                       | 修改手工配置的 `pack.entry` 或生成模板，运行 `pnpm run build` 让 `vp pack` 刷新。只构建 `packages/*` 可用 `pnpm run build:packages`                                                                             |
| `apps/web/src/generated/*` 的 TypeScript 和 Mermaid                                                    | 按 [Web 输入清单](apps/web/vite.config.ts) 修改 `examples/models/` 中的模型，运行 `pnpm exec vp run compile:statecharts`                                                                                        |
| `examples/packages/npm-example/*`                                                                      | 修改[结账模型](examples/models/checkout/)，运行 `pnpm exec vp run '@stateclause/web#build:checkout'`                                                                                                            |
| `examples/packages/effect-example/*`                                                                   | 修改 [Effect 模型和服务映射](examples/models/effect-checkout/)，运行 `pnpm exec vp run '@stateclause/effect-consumer#build:unit'`                                                                               |
| `examples/packages/agent-action-gate/dist/`                                                            | 修改[门控模型](examples/models/agent-action-gate/agent-action-gate.sc)或[回放脚本](examples/packages/agent-action-gate/src/replay.ts)，运行 `pnpm run example:gate`。生成文件不提交                             |
| `examples/packages/patrol-bot/dist/`                                                                   | 修改[巡检模型](examples/models/patrol-bot/patrol-bot.sc)或[回放脚本](examples/packages/patrol-bot/src/replay.ts)，运行 `pnpm run example:patrol`。生成的双入口与回放产物均不提交                                |
| `examples/packages/werewolf-configurable/dist/`                                                        | 修改[配置版模型](examples/models/werewolf-configurable)或[宿主](examples/packages/werewolf-configurable/src)，运行 `pnpm run example:werewolf-configurable`。生成文件不提交                                     |
| `examples/packages/werewolf/dist/`                                                                     | 修改[五机模型](examples/models/werewolf)或[宿主](examples/packages/werewolf/src)，运行 `pnpm run example:werewolf`。生成的双入口与回放产物均不提交                                                              |
| `backlog/**/*.md`                                                                                      | 仅通过 [Backlog CLI](AGENTS.md#记录放在哪里) 的 `draft create`、`draft edit`、`task create`、`task edit` 等命令写入，用 `view` 回读。构建不会刷新这些记录                                                       |

生成任务先由 Langium 校验文法。产物使用 `production` 模式，避免解析器的调试日志混入 CLI JSON 或语言服务协议。随后[扩展脚本](packages/statechart-compiler/scripts/extend-textmate.mjs)为 TextMate 补上名称、字段、数字与四则运算符，注释优先于除号。VS Code 扩展打包时复制这份语法。[分词测试](packages/statechart-compiler/tests/textmate.test.ts)用仅开发期的 `vscode-textmate/wasm` 核对仓内和导出 Skill 示例，主题改动还需[桌面验收](docs/VSCODE.md)。

两个示例包的源码、清单、构建配置和 `.stateclause.json` 均由 `emit-pkg` 与 `vp pack` 管理。摘要冲突时按[旧目录升级说明](docs/EMIT-PKG.md#默认排版与旧目录升级)处理。

### 手工维护

- 编译器关闭了自动导出，按平台手工维护 [package.json 的公开子路径](packages/statechart-compiler/package.json)，由 `pnpm run test:packages` 验证隔离消费。
- [statechart.descriptor.yml](packages/statechart-compiler/statechart.descriptor.yml) 维护语言服务、示例和文档索引。[descriptor.test.ts](packages/statechart-compiler/tests/descriptor.test.ts) 核对配置与资源路径，[coverage.test.ts](packages/statechart-compiler/tests/coverage.test.ts) 检查语料覆盖。打包时重写的 `dist` 副本由构建生成。
- [README.md](README.md) 与 `docs/` 按[记录分工](AGENTS.md#记录放在哪里)维护。修改语言契约前按[语法与语义变更 Skill](.agents/skills/dsl-syntax-evolution/SKILL.md) 提案。[docs-drift.test.ts](tests/docs-drift.test.ts) 检查相对链接、协作入口并运行 README 示例。

### 独立语言 Skill

[skills/stateclause/](skills/stateclause/SKILL.md) 是可整体复制的语言指南。[write-statechart](.agents/skills/write-statechart/SKILL.md) 只补充仓内操作。修改语法或语义时，同步维护入口、相关参考页和可运行示例。相对链接须留在导出目录内。完整模型用 `sc` 代码块或 `.sc` 文件，多文件模块各用一个子目录。错误片段用行内代码解释。

在仓库根构建并检查导出内容。编译器包将完整目录放在 `dist/skills/stateclause/`。下列命令同时生成可移交的本地安装包。

```sh
pnpm run build:packages
pnpm exec vp test run packages/statechart-compiler/tests/skill.test.ts
pnpm run test:packages
stage=$(mktemp -d)
(cd packages/statechart-compiler && pnpm pack --out "$stage/compiler.tgz")
```

[Skill 测试](packages/statechart-compiler/tests/skill.test.ts)校验入口元数据、路径、全部示例和模块引用。隔离包测试通过 `install-skill` 安装并逐文件比对，再用安装后的示例验证规则求值和 Effect 生成。外部项目可在项目根目录运行 `pnpm add -D ./compiler.tgz`，然后用 `pnpm exec stateclause install-skill` 安装本地 Skill。仓内继续维护 `skills/stateclause/` 这一份源文件。

做生成盲测时，将 CLI 安装在测试工作区之外，仅向两组开放相同的命令接口。一组只读系统提示词，另一组只读完整 Skill 目录。隔离仓库、安装包内其他资料和对方答案。用相同任务、模型及预算，分别记录首次校验通过率与按诊断修复后的结果。

### 系统提示词维护

[statechart-system-prompt.md](packages/statechart-compiler/prompts/statechart-system-prompt.md) 是手工维护的 `.sc` 生成指南。仓库保留 [lai.config.jsonc](packages/statechart-compiler/lai.config.jsonc) 和 `langium-ai-tools` 供辅助编写和评测。提示词不是确定性构建产物，发布包直接收录原文。

日常随语法和语义变更增量修订规则与示例。[guides.test.ts](packages/statechart-compiler/tests/guides.test.ts) 核对 MCP 返回的两份指南，校验其中的 `.sc` 片段并编译示例。构建编译器后运行 `pnpm exec vp test run packages/statechart-compiler/tests/guides.test.ts tests/docs-drift.test.ts`。

积累多次语言变更后，在大里程碑复查提示词结构。按以下步骤重蒸馏，验收通过后才替换原文。

1. **起草**。以最新 [statechart.langium](packages/statechart-compiler/src/language/statechart.langium)、[语法手册](docs/DSL-SYNTAX.md) 和[有效 ADR](docs/adr/) 为依据，参考 [lai-gen-sysprompt](.agents/skills/lai-gen-sysprompt/SKILL.md)，在临时工作树的同一路径生成候选稿。逐项核对既有语义约束、反例和迁移诊断，清除已失效的说法。
2. **对照评测**。在原稿与候选稿上运行上述测试。保持模型、参数和题集一致，运行 `pnpm exec vpx packages/statechart-compiler/evals/run-evals.ts --mode=llm` 比较通过率和逐题行为。该模式需配置 `OPENAI_API_KEY`。默认 `--mode=reference` 只检查参考答案，不能替代 LLM eval。
3. **隔离盲测**。给独立子代理相同题目，每组只看分配到的一版提示词，隔离源码、测试、仓内示例和其他组答案。由主持者用 CLI 校验生成的 `.sc` 并对照预期行为。将版本、结果和失败用例记入任务。三项验收均无退化后再替换，缺少证据时保留原稿。

## 复现探索与查询

构建后运行 `pnpm exec vp test run apps/web/tests/fog-harbor.test.ts apps/web/tests/harbor-reachability.test.ts apps/web/tests/payment-check.test.ts`。测试用真实 Actor 重放探索路径，检查重复调查、错误恢复和结局，并用模拟时钟验证查询与取消。调频测试在五种证据组合下分别求值 `0000` 到 `9999`，图遍历用正确和错误频率各一个代表值，连同其他事件核对每个非终态是否仍可到达救援结局。手动对照见[雾港回声](README.md#试玩雾港回声)和[支付查询](README.md#试用支付查询)。

要验证两处边界，在临时副本上运行 `node packages/statechart-compiler/dist/cli/main.mjs check <文件路径>`。

- 在[雾港回声](examples/models/fog-harbor/fog-harbor.sc)的 `progress` 第一条条件后追加 `=> 1`。策略 `count` 只写条件，会在 `=>` 处报错。需要写出贡献值时可用 `sum`，其右值支持 `1 + 1` 等算式。
- 把[支付查询](examples/models/features/payment-check.sc)中 `invoke lookup` 的整行 `onDone` 改为 `onDone -> match ctx.result { | _ => Found }`。调用成功时直接匹配的选择器须为 `event.output`，此处会报 `Invoke match selector must be event.output.`。

## XState v6 四层验证

在已提交的干净检出中，从仓库根目录运行以下命令。工作区验收覆盖[基础示例](examples/models/basics)的五台单机、[雾港回声](examples/models/fog-harbor)、[支付查询](apps/web/tests/payment-check.test.ts)、[主备支付示例](apps/web/tests/checkout.test.ts)和调用消费者，无需 `STATECLAUSE_V6_DIR`。漂移检查与独立包安装单独执行，后者需要 pnpm 缓存或网络。最后一组命令使用实验自己的锁文件。

```bash
pnpm install --frozen-lockfile
pnpm run verify
node scripts/check-generated.mjs
node scripts/smoke-emit-pkg.mjs
node scripts/smoke-effect-pkg.mjs
(
  cd experiments/xstate-v6
  pnpm install --frozen-lockfile
  pnpm run check:probes
)
```

| 层次            | 可复核的结果                                                                                                                                                                                                                                                                                                                     |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DSL 诊断        | `verify` 检查 Langium 解析、引用和语义诊断，覆盖 CLI、LSP、MCP 与浏览器入口。可用 [CLI 示例](README.md#从仓库根目录运行-cli)单独检查脚本。                                                                                                                                                                                       |
| 纯数据与 JSON   | [实验探针](experiments/xstate-v6/probes/cli.test.ts)用 XState CLI 对纯数据转移执行 `validate` 和 `simulate`，得到 idle → paid。函数转移需要求值器。[独立包测试](scripts/compare-emitted-actors.mjs)将生成的 CheckoutFlow 经 `machineToJSON` 导出，即使绑定为空也含 `@code`，预期 `validate` 退出 1 并返回 `EVALUATOR_REQUIRED`。 |
| TypeScript 契约 | `verify` 检查生成源码与调用签名。[独立包脚本](scripts/smoke-emit-pkg.mjs)真正构建、打包和安装 tarball，在外部消费者对安装后的声明和默认单机输出运行类型正负例。                                                                                                                                                                  |
| 真实 Actor      | [模拟测试](packages/statechart-compiler/tests/simulate.test.ts)用受控时钟核对 DoorLock 的 30 秒边界和旧定时器取消。[调用测试](packages/statechart-compiler/tests/invoke.test.ts)覆盖完成、失败与中止。独立包脚本用已知轨迹核对安装包和单机输出的状态、上下文、动作与时序。                                                       |

更新基线时同步[能力表](docs/XSTATE-COVERAGE.md)。`check-generated.mjs` 检查 `packages`、`apps/web/src/generated`、`examples/packages/npm-example`、`examples/packages/effect-example` 及 Effect 宿主和消费者清单的 Git 状态，未提交的指南改动也会触发它。

### 查询与失败的验收

按上方顺序逐条运行，避免编译器重建与重复生成检查相互干扰。

- `verify` 中的[规则差分](packages/statechart-compiler/tests/rule-differential.test.ts)对照浏览器与生成代码的结果、事实、命中分支、绑定和异常。[事实导出测试](packages/statechart-compiler/tests/seed-export.test.ts)核对扁平值导出、嵌套值拒绝及原始轨迹保留。
- [纯包脚本](scripts/smoke-emit-pkg.mjs)安装两个独立生成的包，用[严格类型正反例](scripts/effect-pkg/cross-package.mts.txt)检查结构兼容的容器可互传、独立声明的名义载荷不可混用。
- [工作区 Effect 示例](docs/EMIT-PKG.md#工作区-effect-结账)用 `pnpm run example:effect` 重新生成并运行。
- [Effect 脚本](scripts/smoke-effect-pkg.mjs)将同一 tarball 装入两个隔离宿主，递归检查根入口和 `./rules` 的 JS 与声明依赖。[Pure 宿主](scripts/effect-pkg/pure.mts.txt)检查 Promise 拒绝值为 `unknown`。[Effect 宿主](scripts/effect-pkg/effect.mts.txt)检查服务推导、`fail`、`catchTag`、原始 Cause 和取消清理。缓存齐备时该脚本可加 `--offline`。

### 读取结构投影

CLI `outline <file> --json` 的 `files[].machines[].structure`、`outlineStatechartSource` 和 MCP `outline_sc` 的 `machines[].structure` 返回相同字段。`layer: "structure"` 和 `effectsExecuted: false` 表示只检查 DSL 结构，未执行用户实现。`ok` 仍反映 DSL 诊断。

仅当 `dataOnly: true` 时才可把 `definition` 单独保存为 JSON 交给 XState CLI。这个投影只覆盖扁平普通状态和终态、无参数事件及简单直连转移。含上下文、实现槽、定时器、动作、守卫或赋值等结构时，`definition` 为 `null`，`structure.diagnostics` 给出原因、从 1 开始的行列和需要绑定的实现名。源文件有错误时禁止投影，完整错误见文件诊断。

[MCP 回放](docs/MCP.md) 直接使用校验后的控制流 IR、现有规则解释器和 Eval 的 XState 模拟时钟，不加载用户生成的 TS。[差分测试](packages/statechart-compiler/tests/mcp-simulation.test.ts) 仅对仓内固定样例运行生成的 Actor，比较守卫、状态、动作和取消顺序。`check:pack` 还会在独立安装的包中通过 stdio 发现并调用两项工具。

[对照测试](packages/statechart-compiler/tests/structure.test.ts)用同一份可信样例核对投影和真实 Actor 的状态轨迹。实际生成机器的 `machineToJSON` 包含上下文和转移函数，beta.14 的 `validate` 和 `simulate` 都返回 `EVALUATOR_REQUIRED`。投影验证无法确认运行时载荷、实现或副作用。
