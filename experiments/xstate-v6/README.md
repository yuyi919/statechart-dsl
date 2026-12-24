# Checkout 隔离实验

按 [ADR 0005](../../docs/adr/0005-module-binding.md) 以 `c2e88da` 的 v5 实现为对照。以下命令使用 Node 26.15.0 和 pnpm 12.29.0。

在仓库根目录验证当前工作区（仅生成 v6，实验当时为 v5）。根检查仍校验本目录的格式，构建、lint、类型检查和测试均无需安装实验依赖。

```sh
pnpm install --frozen-lockfile
pnpm run verify
```

实验有独立的 pnpm 工作区和锁文件。从仓库根目录切换到实验目录后运行完整验收。

```sh
cd experiments/xstate-v6
pnpm install --frozen-lockfile
pnpm run check
```

也可在本目录单独运行各项检查。绑定、轨迹与安装检查都会先构建宿主服务并重新生成两种方案。

| 命令                      | 覆盖范围                               |
| ------------------------- | -------------------------------------- |
| `pnpm run check:ir`       | 手写 IR 的类型与结构                   |
| `pnpm run check:bindings` | 共享配置工厂与双 emit 的绑定类型及负例 |
| `pnpm run check:traces`   | Checkout 运行轨迹与取消清理            |
| `pnpm run check:pack`     | 隔离安装生成包并检查公开声明           |
| `pnpm run check:probes`   | 上游行为探针，使用 Node 实验性模块模拟 |

同平台的 pnpm store 已缓存上述依赖后，干净检出也可用 `pnpm install --offline --frozen-lockfile` 安装，再执行相同检查。锁定 XState 6.0.0-beta.14、@xstate/effect 1.0.0-beta.6 与 Effect 4.2.1。首次验证时 beta.14 发布不足 24 小时，pnpm 拒绝冻结安装，因此仅在本目录为该精确版本保留发布时长例外。

[手写 IR](./ir.ts) 中的类型体是供实验生成器使用的 TypeScript 片段。Checkout 在 PAY 时根据 canPay 选择分支，两支均记录审计。通过后按 paymentFlow 别名调用 PaymentFlow，透传输入并接收共享 PaymentResult。子机有独立的审计动作，chargeCard 仅声明逻辑服务名。这里的检查覆盖类型引用、调用关系与 match 分支，实际运行行为另由 Actor 测试验证。
