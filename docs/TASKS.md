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

## 为什么默认不启用任务输出缓存

先用真实构建确认任务边界。模板的 Web 构建很轻，默认保持双平台冷验，不归档、不启用远程缓存。依赖安装的 pnpm 缓存不是制品缓存。

Web 的任务提供了限定工作区 lockfile、Node pin 和 `dist` 的本地候选策略。支持 Vite Task 文件追踪的环境可以显式运行：

```text
pnpm exec vp run --cache --remote-cache off '@starter/web#build:unit'
```

在模板固定版本上实测 Ubuntu 与 Windows：冷跑 miss、再次运行 hit、删除 Web 的 dist 后逐文件哈希恢复一致；分别改变 Vite 环境变量、共享库构建结果和锁文件，都令 Web 重新构建。两次单轮样本的整个目标命令（包括仍会重跑的库）冷跑约 2.16–2.29 秒，热跑约 1.39–1.46 秒；这不是长期基准，也没测跨机器共享。

缓存选项不会强制重放标为 `cache: false` 的 pack、watch 和验证步骤。尤其不能让缓存掩盖 pack 自动更新清单的验证。第一次把同样策略用于真实应用时，按 [仓内 Skill 的实验清单](../.agents/skills/vite-plus-workflow/references/task-orchestration.md) 验证删除产物后的恢复、源文件/依赖/环境/锁文件失效和实际收益，再决定是否启用。运行环境无法启用文件追踪时，使用默认无缓存工作流，而不是放松沙箱隔离。

参考：[Vite Task Run](https://viteplus.dev/guide/run)、[任务缓存](https://viteplus.dev/guide/cache)、[自动追踪](https://viteplus.dev/guide/automatic-data-tracking)。
