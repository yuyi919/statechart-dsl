# ADR 0006 · Checkout 的双目标生成策略

状态 `Accepted`

TASK-21 的手写 IR 优先使用共享配置工厂，保留双 emit 作为备选。实验时 `.sc` 编译器生成 XState 5.19.2。当前生成目标见 [ADR 0015](0015-single-target.md)，绑定方式见 [ADR 0005](0005-module-binding.md)。

## 背景与约束

按 [ADR 0005](0005-module-binding.md) 的绑定边界，[实验](../../experiments/xstate-v6/README.md)让 Checkout 按别名调用 PaymentFlow。Pure 消费者只需 XState。Effect 消费者应能从父机推导出子机依赖，并使用宿主提供的同一个服务值。

## 候选与取舍

两种策略均保留 `PaymentGateway`，父机或子机的动作再要求 `Audit` 时推导为 `PaymentGateway | Audit`。共享工厂无需生成器引入 `any` 或双重断言。下表按安装包中全部 JS、声明文件及压缩包分别计字节，最后一列为安装后 PAY 调用栈的位置。

| 策略            |   JS |   DTS |  tgz | Pure / Effect                     |
| --------------- | ---: | ----: | ---: | --------------------------------- |
| 共享配置工厂    | 5572 | 12877 | 3197 | 均为 `config.mjs:54`              |
| 同一 IR 双 emit | 7072 | 12801 | 3096 | `index.mjs:94` / `effect.mjs:109` |

## 决策与非目标

选共享工厂。两个目标可在同一处断点检查 PAY 分支，展开后的 JS 少 1500 字节，代价是声明多 76 字节、压缩包多 101 字节。双 emit 便于直接跟踪各自入口。这些位置只对应生成的 JS，尚未验证到 `.sc` 的源码映射。结论限于这组 IR，不改变语法或默认目标。

跨目标混用的静态限制仅覆盖父子机组合。宿主须为 Pure 选择 `createActor`，为 Effect 选择 `createEffectActor`。上游类型允许反向搭配。[ADR 0018](0018-effect-actor-host.md) 补充了误用 `createActor` 时可能得到正常业务结果的反例与根机启动检查。缺服务的类型错误出现在将 `Effect.scoped(createEffectActor(checkout, { input }))` 交给 `Effect.runPromise` 时。

## 可重复证据

实验提交 `e717287`，Linux、Node 26.15.0、pnpm 12.29.0、TypeScript 7.1.2、Vite+ 1.10.0。独立锁定 `xstate@6.0.0-beta.14`、`@xstate/effect@1.0.0-beta.6`、`effect@4.2.1`。在实验提交从仓库根目录先验证 v5，再运行独立实验。

```sh
pnpm install --frozen-lockfile
pnpm run verify
cd experiments/xstate-v6
pnpm install --frozen-lockfile
pnpm run check
```

- 两个 tarball 各在 Pure、Effect 消费者中安装，四次 PAY 均得到 Paid。根入口与 `./rules` 的 JS 和声明均隔离 Effect 和宿主服务。源码和安装后的严格 NodeNext 检查复用正例与 25 个负例（Pure 12、Effect 13），包括缺实现和缺服务。
- 每种策略通过 5 条 Pure 和 6 条 Effect 轨迹，共 22 条。规则只求值一次，父子同名审计互不干扰。Pure 拒绝值按 `unknown` 处理，Effect 保留原始 Cause 并区分业务失败、缺陷和中断。父机取消后各清理一次，迟到的 Promise 不改变 Cancelled 终态。

## 回滚与复查条件

共享策略若丢失推导、需要不安全断言或泄漏依赖，复验双 emit。当时为两者均失败预留的旧版本回退选项已由 [ADR 0015](0015-single-target.md) 撤销。升级依赖时重跑[上游探针](../../experiments/xstate-v6/probes/README.md)。

- 内联 `invoke.src` 链计入末次调用 Effect 逻辑的边。10 条边仍推导出 Gateway，11 条边推导为 `never`，运行时仍调用服务。正式生成器仅对 Effect 目标拒绝此类超过 10 条边的链，状态嵌套深度不受此限。
- CLI 的 `validate`、`simulate` 对数据转移通过，对函数转移均报 `EVALUATOR_REQUIRED`，继续用真实 Actor 验证行为。
- 本轮计时器（#5890）和三级停止（#5867）通过。#5892 探针以复现竞态为通过条件。子机 done、父机仍 working 时立即保存并恢复，父机等待 1 秒仍未完成。暂不承诺异步子机跨重启恢复。
