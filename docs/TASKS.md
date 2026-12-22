# 工作区任务编排

根工作区通过 Vite Task 编排，不引入第二个任务运行器。四个包各自在自己的 `vite.config.ts` 声明 `build:unit`。应用的对象式 `dependsOn` 从声明的 workspace dependencies 找同名构建任务。只构建 Web 时也会先 pack 两个库，但不会构建 Server；这不是仅靠根命令的运行先后约定。

```text
contract build:unit ─┬─> web build:unit    (vp build)
shared   build:unit ─┴─> server build:unit (vp pack)

build:workspace  ──> check:workspace ──┐
                 ├─> test:workspace ───┼─> verify:workspace (启动、请求、关闭)
                 └─> smoke:packages ────┘
```

第一个图中两个应用都等待两个库。第二个图中构建只跑一次；之后三个先决任务可并行。CI 用套件入口 `pnpm run verify`，另外检查 pack 自动生成的清单无漂移。开发则先完成有限的库准备，再并行运行四个监听；`--parallel` 不是构建的代替。

| 需要什么                 | 命令                                                                               |
| ------------------------ | ---------------------------------------------------------------------------------- |
| 完整生产验收             | `pnpm run verify`                                                                  |
| 只构建 Web 和它需要的库  | `pnpm exec vp run '@starter/web#build:unit'`                                       |
| 构建 shared 和它的使用方 | `pnpm exec vp run --filter '...{./packages/shared}' --fail-if-no-match build:unit` |
| 查看完整验证计划         | `pnpm exec vp run --dry-run --json verify:workspace`                               |
| 查看单次缓存细节         | `pnpm exec vp run --last-details`                                                  |

`vp run --json` 列静态任务，`--dry-run --json` 列具体计划和依赖边。仓库的测试会断言直接目标只包含相应的三个任务，以及全量验收的等待关系。固定版本 Vite+ 1.10.0 没有 Turbo 的 `--affected` / `[ref]` Git 选择；CI 不因本地可以指定包而减少覆盖。

## Web 本地任务缓存

根配置默认缓存配置任务。Web 的 `compile:statecharts`、`build:unit` 和编译器的 `langium:generate` 只使用本地缓存。pack、watch 和验收步骤仍显式关闭缓存。可用以下命令对比缓存和无缓存结果。

```sh
pnpm exec vp run -v --cache --remote-cache off '@starter/web#build:unit'
pnpm exec vp run -v --no-cache '@starter/web#build:unit'
```

Web 的两个任务都显式列出输入，避免受限 Linux 上依赖自动文件追踪。生成任务读取 `.sc` 和刚打包的编译器，两个子命令共享输入，防止格式化步骤重放旧代码。构建任务还读取 Web 源码、静态文件、环境文件以及共享包制品。新增输入时同步修改 `apps/web/vite.config.ts`。

验证时先连续运行两次缓存命令，移走 Web 的 `dist` 再运行，比较恢复内容。分别改动一份 `.sc` 和生成器输出，确认生成、格式化和 Web 构建均重新执行，未改动的 Langium 步骤仍命中。还原后对照无缓存构建。

参考：[Vite Task Run](https://viteplus.dev/guide/run)、[任务缓存](https://viteplus.dev/guide/cache)、[自动追踪](https://viteplus.dev/guide/automatic-data-tracking)。
