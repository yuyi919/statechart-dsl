# Checkout 隔离实验

按 [ADR 0005](../../docs/adr/0005-module-binding.md) 以 `c2e88da` 的 v5 实现为对照。此目录使用独立的 pnpm 工作区和锁文件，不参与根工作区的构建。Node 26.15.0、pnpm 12.29.0 下从仓库根目录运行：

```sh
cd experiments/xstate-v6
pnpm install --frozen-lockfile
pnpm run check:ir
```

同平台的 pnpm store 已缓存上述依赖后，干净检出也可用 `pnpm install --offline --frozen-lockfile` 安装，再执行相同检查。锁定 XState 6.0.0-beta.14、@xstate/effect 1.0.0-beta.6 与 Effect 4.2.1。首次验证时 beta.14 发布不足 24 小时，pnpm 拒绝冻结安装，因此仅在本目录为该精确版本保留发布时长例外。

[手写 IR](./ir.ts) 中的类型体是供实验生成器使用的 TypeScript 片段。Checkout 在 PAY 时根据 canPay 选择分支，两支均记录审计。通过后按 paymentFlow 别名调用 PaymentFlow，透传输入并接收共享 PaymentResult。子机有独立的审计动作，chargeCard 仅声明逻辑服务名。这里的检查覆盖类型引用、调用关系与 match 分支，实际运行行为另由 Actor 测试验证。
