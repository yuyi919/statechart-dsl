# 工作区任务编排

四个库和三个应用各有 `build:unit`。两个结账示例包都沿用生成的 `build` 脚本，分别由 Web 和 Effect 消费者调用。以下是 `pnpm exec vp run --dry-run --json verify:workspace` 展开的直接依赖，箭头从前置任务指向消费者。

```text
statechart-compiler langium:generate → statechart-compiler build:unit
contract + shared → server build:unit
statechart-compiler → stateclause (apps/vscode) build:unit
statechart-compiler → effect-services → effect-consumer emit:checkout → effect-consumer build:unit
statechart-compiler → agent-action-gate build:unit
statechart-compiler → patrol-bot build:unit
statechart-compiler → werewolf build:unit
statechart-compiler → werewolf-configurable build:unit
contract + shared + statechart-compiler + effect-consumer → web compile:statecharts
statechart-compiler → web emit:checkout → web build:checkout
contract + shared + statechart-compiler + effect-consumer + web compile:statecharts + web build:checkout → web build:unit
reasoner build:unit 独立执行

build:workspace → check:workspace、test:workspace、smoke:packages
audit:boundaries → test:workspace
check:workspace、test:workspace、smoke:packages → verify:workspace（生产冒烟）
```

库名均代表其 build:unit。全量构建展开十八个任务，单独 Web 展开十一个，跳过 Server、VS Code、reasoner、门控、巡检和狼人杀。任务数与实际执行命令数不同。有些任务包含多个命令。Linux 和 Windows CI 在验收后运行 `node scripts/check-generated.mjs`，检查 `packages`、`apps/web/src/generated` 和 `examples/packages/{npm-example,effect-example}` 下的修改、删除与未忽略的新增文件。

| 需要什么                     | 命令                                                                                         |
| ---------------------------- | -------------------------------------------------------------------------------------------- |
| 完整生产验收                 | `pnpm run verify`                                                                            |
| 在单测启动前粗筛 TS 模块边界 | `pnpm exec vp run audit:boundaries`                                                          |
| 运行动态机器演练             | `pnpm run dev` 后打开 [EmotionIntake](http://127.0.0.1:5173/#emotion)                        |
| 对照 AOT 与动态机器          | `pnpm exec vp test run packages/statechart-compiler/tests/live-machine-differential.test.ts` |
| 回放 Agent 工具门控          | `pnpm run example:gate`                                                                      |
| 构建并回放双点巡检           | `pnpm run example:patrol`                                                                    |
| 构建并回放七人狼人杀         | `pnpm run example:werewolf`                                                                  |
| 回放配置版狼人杀             | `pnpm run example:werewolf-configurable`                                                     |
| 只构建 Web 和它需要的库      | `pnpm exec vp run '@stateclause/web#build:unit'`                                             |
| 构建 shared 和它的使用方     | `pnpm exec vp run --filter '...{./packages/shared}' --fail-if-no-match build:unit`           |
| 查看完整验证计划             | `pnpm exec vp run --dry-run --json verify:workspace`                                         |
| 查看开发启动计划             | `pnpm exec vp run --dry-run --json dev:stack`                                                |
| 查看单次缓存细节             | `pnpm exec vp run --last-details`                                                            |

`vp run --json` 列静态任务，`--dry-run --json` 列具体计划和依赖边。[任务图测试](../tests/task-plan.test.ts)核对 Web 构建、开发准备和全量验收的依赖。固定版本 Vite+ 1.10.0 没有 Turbo 的 `--affected` / `[ref]` Git 选择；CI 不因本地可以指定包而减少覆盖。

`pnpm run dev` 的 `dev:stack` 等待 Web 的 `compile:statecharts`、`build:checkout`、Effect 消费者和 reasoner 的 `build:unit`，再并行启动各库和应用的监听任务。启动后修改 `.sc` 不会自动重新生成。基础示例、雾港回声和[支付查询](../examples/models/features/payment-check.sc)用 `pnpm exec vp run compile:statecharts` 刷新，主备支付见[工作区结账示例](EMIT-PKG.md#工作区结账示例)。

运行 `pnpm run example:effect` 会先构建服务与生成包、打包共享绑定并检查消费者类型，再启动 Node 示例。修改 [Effect 模型](../examples/models/effect-checkout) 后重新运行此命令。Playground 的 [Effect 演示](http://127.0.0.1:5173/#effect)按需加载相同的绑定。

## Web 本地任务缓存

根配置默认缓存配置任务。Web 的 `compile:statecharts`、`build:unit` 和编译器的 `langium:generate` 只使用本地缓存。`emit:checkout` 和 `build:checkout` 关闭缓存，每次都检查生成文件摘要并重新构建示例包。pack、watch 和验收步骤也关闭缓存。可用以下命令对比缓存和无缓存结果。

```sh
pnpm exec vp run -v --cache --remote-cache off '@stateclause/web#build:unit'
pnpm exec vp run -v --no-cache '@stateclause/web#build:unit'
```

Web 的两个缓存任务都显式列出输入，避免受限 Linux 上依赖自动文件追踪。生成任务读取 `examples/models/basics/*.sc`、`examples/models/fog-harbor/*.sc`、`examples/models/features/payment-check.sc` 和刚打包的编译器，三次生成和格式化共享输入，防止格式化步骤重放旧代码。构建任务还读取 Web 源码、静态文件、环境文件以及共享包制品。主备支付的缓存输入还包括 `examples/models/checkout/*.sc` 和示例包的 `dist`、`package.json`、`.stateclause.json`。Effect 示例另跟踪模型和三个工作区包的清单与制品。新增输入时同步修改 `apps/web/vite.config.ts`。

验证时先连续运行两次缓存命令，移走 Web 的 `dist` 再运行，比较恢复内容。分别改动一份 `examples/models/basics` 下的 `.sc` 和生成器输出，确认生成、格式化和 Web 构建均重新执行，未改动的 Langium 步骤仍命中。还原后对照无缓存构建。

参考：[Vite Task Run](https://viteplus.dev/guide/run)、[任务缓存](https://viteplus.dev/guide/cache)、[自动追踪](https://viteplus.dev/guide/automatic-data-tracking)。
