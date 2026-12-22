# v6 上游边界探针

从仓库根目录运行。与[隔离实验](../README.md)共用锁文件。实测 Node 26.15.0、pnpm 12.29.0、TypeScript 7.1.2、XState 6.0.0-beta.14、@xstate/effect 1.0.0-beta.6、Effect 4.2.1。

```sh
cd experiments/xstate-v6
pnpm install --frozen-lockfile
pnpm exec tsc --noEmit -p probes
node --experimental-test-module-mocks --test --test-timeout=15000 probes/*.test.ts
```

六项测试固定本版行为，升级时结果有变就复查。类型检查独立运行，Node 直接运行 TypeScript 会跳过类型断言。

## CLI 和服务推导

- [CLI](./cli.test.ts) 将两台机器经 `machineToJSON` 写入临时目录，运行已安装的 xstate 命令。数据转移通过 `validate`，`simulate` 依次得到 idle、paid，未验证运行时载荷或执行副作用。函数转移在 `/states/idle/on/GO` 产生 `@code`，两条命令均退出 1 并返回 `EVALUATOR_REQUIRED`。保留真实 Actor 测试。
- [深度](./depth.test.ts) 从根机沿内联 `invoke.src` 逐边计数，计入最后一次调用 Effect 逻辑。d10 → … → d1 → charge 共 10 台机器、10 条边。`RequirementsFrom` 推导出 Gateway，缺服务时宿主调用无法通过类型检查。再包一层 d11 就推导成 `never`，缺服务仍能编译。运行时显式注入，两条链各调用一次服务。仅 Effect 目标需在生成前拒绝超过 10 条边的此类链。该结果不衡量状态节点嵌套深度。

## Effect 运行结果

- [#5890](https://github.com/statelyai/xstate/issues/5890) 在[两次独立运行](./runtime.test.ts)中，自发 TICK 上限均为 1501。5 ms 的 after 和 Effect.timeout 均在流量结束前触发，一次实测分别为第 11 和 89 次。具体计数随调度变化，测试只断言区间。
- [#5867](https://github.com/statelyai/xstate/issues/5867) 的[三级停止测试](./stop.test.ts)借助 Node 实验性模块模拟，按[上游用例](https://github.com/statelyai/xstate/blob/next/packages/xstate-effect/src/stop.test.ts)仅延迟同级 slow 的 durable startActor，保留真实执行队列。外部 stop 返回时根机与中间机均已停止，孙级回调已清理一次，随后才放行。此项取消能力是本轮必要条件。
- [#5892](https://github.com/statelyai/xstate/issues/5892) 在[子机完成测试](./runtime.test.ts)中仍可复现。`sendAndAwait(GO)` 后立即保存的 JSON 是父 working、子 done。恢复后等待 1 秒超时，父机仍 active 且处于 working。不中断执行和父机进入 success 后再保存恢复均得到 success。本测试以复现缺陷为通过条件，现阶段不承诺异步子机跨重启恢复，留待 TASK-37 复核。
