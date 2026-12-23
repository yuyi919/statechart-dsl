# 开发与验证

使用 `.node-version` 与 `packageManager` 固定环境。只维护一个 pnpm lockfile；CI 不修改源文件、不发布、不部署。

```sh
pnpm install --frozen-lockfile
pnpm run verify
```

- `verify` 在本地和 CI 走[同一任务图](docs/TASKS.md)，不发布也不部署。
- 静态检查从根运行 `vp check`，设置、格式及测试收集集中在根 Vite 配置；各包以自己的 `tsconfig.json` 继承 `tsconfig.base.json`。
- `test` 运行 Vitest 测试，并校验包的配置、依赖方向、循环、公开入口与 Node/共享源码边界。
- `build` 通过 `vp run -r build:unit` 按工作区依赖先构建共享包，再构建应用。浏览器用 `vp build`、Node 应用用 `vp pack`；共享包统一使用自身 Vite 配置中的 `pack`，默认 `unbundle: true` 并生成声明。
- `exports.enabled: true` 由 pack 更新清单；增删公开入口只改 `pack.entry`，重新 pack 后提交机器生成的清单差异。`pnpm run build:packages` 只构建 `packages/*`。更新[结账示例包](docs/EMIT-PKG.md#工作区结账示例)用 `pnpm exec vp run '@stateclause/web#build:checkout'`。CI 复跑并检查清单无漂移，不手填产物路径。
- `test:packages` 在临时目录按清单复制制品、编译器资源与运行依赖，无工作区源码或链接。验证 JS、声明、推理查询、编译生成、浏览器打包与求值、CLI JSON、LSP 和 MCP。负例在临时副本逐项移除入口和指南，并注入间接 Node 内置依赖。
- `test:production` 把两份制品复制到无工作区、无依赖目录的临时位置，用真实 Node 进程验证 HTML、JS/CSS MIME、HTTP 正反例和关闭。
- `.gitattributes` 在 Windows 检出时也保留文本 LF；不复写 Vite+ 已有的 LF 默认值。LF 文件提交前保持 `pnpm exec vp fmt --check` 通过。
- 维护工作区流程时先读仓内 [Vite+ Skill](.agents/skills/vite-plus-workflow/SKILL.md)。确认 `vp` 的内置命令与命名任务，以及命令实际运行的包目录。

## 复现探索与查询

构建后运行 `pnpm exec vp test run apps/web/tests/fog-harbor.test.ts apps/web/tests/harbor-reachability.test.ts apps/web/tests/payment-check.test.ts`。测试用真实 Actor 重放探索路径，检查重复调查、错误恢复和结局，并用模拟时钟验证查询与取消。调频测试在五种证据组合下分别求值 `0000` 到 `9999`，图遍历用正确和错误频率各一个代表值，连同其他事件核对每个非终态是否仍可到达救援结局。手动对照见[雾港回声](README.md#试玩雾港回声)和[支付查询](README.md#试用支付查询)。

要验证表达式和转移的边界，在临时副本中分别把 `progress` 的一处 `=> 1` 改为 `=> 1 + 1`，把支付查询中 `invoke lookup` 的整行 `onDone` 改为 `onDone -> match ctx.result { | _ => Found }`。对每个副本运行 `node packages/statechart-compiler/dist/cli/main.mjs check <文件路径>`，前者在 `+` 处报词法错误，后者在 `match` 处要求转移目标。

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
| 真实 Actor      | [模拟测试](packages/statechart-compiler/tests/simulate.test.ts)用受控时钟核对 DoorLock 的 30 秒边界和旧定时器取消。[调用测试](packages/statechart-compiler/tests/invoke.test.ts)覆盖完成、失败与中止。独立包脚本把两种 v6 输出分别与隔离的 v5 对照，比较状态、上下文、动作与时序。                                               |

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

[对照测试](packages/statechart-compiler/tests/structure.test.ts)用同一份可信样例核对投影和真实 Actor 的状态轨迹。实际生成机器的 `machineToJSON` 包含上下文和转移函数，beta.14 的 `validate` 和 `simulate` 都返回 `EVALUATOR_REQUIRED`。投影验证无法确认运行时载荷、实现或副作用。
