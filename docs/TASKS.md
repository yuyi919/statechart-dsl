# 工作区任务编排

四个库和两个应用各有 `build:unit`。结账示例包沿用生成的 `build` 脚本，由 Web 调用。以下是 `pnpm exec vp run --dry-run --json verify:workspace` 展开的直接依赖，箭头从前置任务指向消费者。

```text
statechart-compiler langium:generate → statechart-compiler build:unit
contract + shared → server build:unit
contract + shared + statechart-compiler → web compile:statecharts
statechart-compiler → web emit:checkout → web build:checkout
contract + shared + statechart-compiler + web compile:statecharts + web build:checkout → web build:unit
reasoner build:unit 独立执行

build:workspace → check:workspace、test:workspace、smoke:packages
以上三个前置任务 → verify:workspace（生产冒烟）
```

库名均代表其 build:unit。全量构建展开十个任务，单独 Web 展开八个，跳过 Server 和 reasoner。任务数与实际执行命令数不同。有些任务包含多个命令。Linux 和 Windows CI 在验收后运行 `node scripts/check-generated.mjs`，检查 `packages`、`apps/web/src/generated` 和 `examples/packages/npm-example` 下的修改、删除与未忽略的新增文件。

| 需要什么                 | 命令                                                                               |
| ------------------------ | ---------------------------------------------------------------------------------- |
| 完整生产验收             | `pnpm run verify`                                                                  |
| 只构建 Web 和它需要的库  | `pnpm exec vp run '@stateclause/web#build:unit'`                                   |
| 构建 shared 和它的使用方 | `pnpm exec vp run --filter '...{./packages/shared}' --fail-if-no-match build:unit` |
| 查看完整验证计划         | `pnpm exec vp run --dry-run --json verify:workspace`                               |
| 查看开发启动计划         | `pnpm exec vp run --dry-run --json dev:stack`                                      |
| 查看单次缓存细节         | `pnpm exec vp run --last-details`                                                  |

`vp run --json` 列静态任务，`--dry-run --json` 列具体计划和依赖边。[任务图测试](../tests/task-plan.test.ts)核对 Web 构建、开发准备和全量验收的依赖。固定版本 Vite+ 1.10.0 没有 Turbo 的 `--affected` / `[ref]` Git 选择；CI 不因本地可以指定包而减少覆盖。

`pnpm run dev` 的 `dev:stack` 等待 Web 的 `compile:statecharts`、`build:checkout` 和 reasoner 的 `build:unit`，再并行启动各库和应用的监听任务。启动后修改 `.sc` 不会自动重新生成。基础示例、雾港回声和[支付查询](../examples/models/features/payment-check.sc)用 `pnpm exec vp run compile:statecharts` 刷新，主备支付见[工作区结账示例](EMIT-PKG.md#工作区结账示例)。

## Web 本地任务缓存

根配置默认缓存配置任务。Web 的 `compile:statecharts`、`build:unit` 和编译器的 `langium:generate` 只使用本地缓存。`emit:checkout` 和 `build:checkout` 关闭缓存，每次都检查生成文件摘要并重新构建示例包。pack、watch 和验收步骤也关闭缓存。可用以下命令对比缓存和无缓存结果。

```sh
pnpm exec vp run -v --cache --remote-cache off '@stateclause/web#build:unit'
pnpm exec vp run -v --no-cache '@stateclause/web#build:unit'
```

Web 的两个缓存任务都显式列出输入，避免受限 Linux 上依赖自动文件追踪。生成任务读取 `examples/models/basics/*.sc`、`examples/models/fog-harbor/*.sc`、`examples/models/features/payment-check.sc` 和刚打包的编译器，三次生成和格式化共享输入，防止格式化步骤重放旧代码。构建任务还读取 Web 源码、静态文件、环境文件以及共享包制品。主备支付的缓存输入还包括 `examples/models/checkout/*.sc` 和示例包的 `dist`、`package.json`、`.stateclause.json`。新增输入时同步修改 `apps/web/vite.config.ts`。

验证时先连续运行两次缓存命令，移走 Web 的 `dist` 再运行，比较恢复内容。分别改动一份 `examples/models/basics` 下的 `.sc` 和生成器输出，确认生成、格式化和 Web 构建均重新执行，未改动的 Langium 步骤仍命中。还原后对照无缓存构建。

参考：[Vite Task Run](https://viteplus.dev/guide/run)、[任务缓存](https://viteplus.dev/guide/cache)、[自动追踪](https://viteplus.dev/guide/automatic-data-tracking)。
