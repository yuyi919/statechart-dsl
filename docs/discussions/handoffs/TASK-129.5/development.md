# TASK-129.5 开发交接 · 宿主资源回收

## 范围与决定

基线 `e67a713`。只涉及 [LIVE-MACHINE 的独立 Node.js 示例](../../../LIVE-MACHINE.md#取消和求值异常时回收宿主资源)、[文档回归测试](../../../../tests/docs-drift.test.ts) 和本项记录。运行时、文法和公开 API 均不变。开发提交保留 In Progress，两条 AC 留给最终独立审查。

以同一份 `Download` 源码创建两个独立实例。规则用事件中的 0 作分母，稳定触发转移求值异常，无须调整解释器预算。调用通过 `node:timers/promises` 的 `delay` 模拟未完成下载，接收 `AbortSignal`。另一个计时器由进入动作启动，独立于调用。退出动作、错误订阅和 `finally` 共享仅作用于该实例的幂等 `release`。

## 验收证据与复现

从仓库根目录运行，实测 Linux、Node 26.15.0、pnpm 12.29.0、编译器 0.3.0（基线工作区构建）和 XState 6.0.0-beta.14。

```bash
pnpm install --frozen-lockfile
pnpm run build:packages
pnpm exec vp test run tests/docs-drift.test.ts packages/statechart-compiler/tests/live-machine.test.ts packages/statechart-compiler/tests/live-machine-differential.test.ts
pnpm exec vp check tests/docs-drift.test.ts docs/LIVE-MACHINE.md
```

本次安装使用已有缓存加 `--offline`。构建 7/7，测试 3 文件 33/33，通过定向格式、lint、类型检查。新增测试先在缺少示例时失败，再从手册提取完整 JS，使用编译器包目录作为工作目录，让 Node 通过包名和公开根出口导入实际构建产物。可将原文保存为该目录下的 `cleanup.mjs`，执行 `node cleanup.mjs`，依次输出 `Cancelled done`、`Loading error`。

- **AC 1**。启动时均为 `Loading active`，计时器存在，信号未中止。正常取消触发一次退出，错误通知为 0。除零时状态名不变，错误订阅收到与快照相同的 `RangeError` 一次，未执行退出动作。两条路径在再次发送任何事件前都已中止信号并释放计时器 1 次，收尾后仍为 1 次。
- **AC 2**。异常后再发 `CANCEL`，仍为 `Loading error`，不触发退出或额外错误。仅删除示例中 `errors.push(error)` 后的 `release()` 重跑，正常取消仍通过，异常路径在收尾前得到 `0 !== 1`，进程退出 1。此反例只在内存执行。

## 审查重点与限制

核对信号和释放次数的断言早于第二个事件及 `finally`，防止兜底掩盖泄漏。仅验证普通 Live Actor 与本地计时器，没有外部请求、Effect 或浏览器演练。取消信号不能证明忽略它的工作已经停止，文末说明了传递信号及由宿主主动终止的责任。全仓验证由整合阶段负责。
