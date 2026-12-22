# v6 上游边界探针

从仓库根目录运行。与[隔离实验](../README.md)共用锁文件。实测 Node 26.15.0、pnpm 12.29.0、TypeScript 7.1.2、XState 6.0.0-beta.14、@xstate/effect 1.0.0-beta.6、Effect 4.2.1。

```sh
cd experiments/xstate-v6
pnpm install --frozen-lockfile
pnpm run check:probes
```

九项测试固定本版行为，升级时结果有变就复查。类型检查独立运行，Node 直接运行 TypeScript 会跳过类型断言。

## CLI 和服务推导

- [CLI](./cli.test.ts) 将两台机器经 `machineToJSON` 写入临时目录，运行已安装的 xstate 命令。数据转移通过 `validate`，`simulate` 依次得到 idle、paid，未验证运行时载荷或执行副作用。函数转移在 `/states/idle/on/GO` 产生 `@code`，两条命令均退出 1 并返回 `EVALUATOR_REQUIRED`。保留真实 Actor 测试。
- [深度](./depth.test.ts) 从根机沿内联 `invoke.src` 逐边计数，计入最后一次调用 Effect 逻辑。d10 → … → d1 → charge 共 10 台机器、10 条边。`RequirementsFrom` 推导出 Gateway，缺服务时宿主调用无法通过类型检查。再包一层 d11 就推导成 `never`，缺服务仍能编译。运行时显式注入，两条链各调用一次服务。仅 Effect 目标需在生成前拒绝超过 10 条边的此类链。该结果不衡量状态节点嵌套深度。

## Effect 运行结果

- [#5890](https://github.com/statelyai/xstate/issues/5890) 在[两次独立运行](./runtime.test.ts)中，自发 TICK 上限均为 1501。5 ms 的 after 和 Effect.timeout 均在流量结束前触发，一次实测分别为第 11 和 89 次。具体计数随调度变化，测试只断言区间。
- [#5867](https://github.com/statelyai/xstate/issues/5867) 的[三级停止测试](./stop.test.ts)借助 Node 实验性模块模拟，按[上游用例](https://github.com/statelyai/xstate/blob/next/packages/xstate-effect/src/stop.test.ts)仅延迟同级 slow 的 durable startActor，保留真实执行队列。外部 stop 返回时根机与中间机均已停止，孙级回调已清理一次，随后才放行。此项取消能力是本轮必要条件。

## 恢复边界（TASK-37）

**不开放生产持久化或可靠重放保证。** 下面的实验在同一进程中用合成数据做 JSON 往返，创建新 Actor 或新 Durable 执行。探针通过表示观察到表中行为，包括丢失与重复。没有模拟进程崩溃、磁盘故障或多工作进程争抢。

安装后可单独复现，以下命令在 `experiments/xstate-v6` 运行。

```sh
node --test --test-timeout=15000 --test-name-pattern='#5892' probes/runtime.test.ts
node --test --test-timeout=15000 probes/restore.test.ts
```

| 中断点                                                                                                                           | 观察结果                                                                                                                                                                                                                                          |
| -------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [#5892](https://github.com/statelyai/xstate/issues/5892) 的 [Effect Actor](./runtime.test.ts) 执行 `sendAndAwait(GO)` 后立即保存 | 父机仍在 working，子机已 done。恢复后等 1 秒超时，父机仍 active 且处于 working。原 Actor 继续运行可到 success，在 success 保存再恢复也保留 success。                                                                                              |
| [同一对父子机](./runtime.test.ts)用 `createDurable` 执行 GO，等待 `executeEffects` 完成，在取下一条消息前保存                    | 只恢复 `checkpoint.snapshot` 时，父机还在 working，第一次取消息就向宿主请求输入。完整检查点保留 `nextTransitionIndex = 2` 和一条 `xstate.done.actor`，恢复后消费它到达 success，下一次才请求宿主输入。宿主返回 EMPTY 作为标记，无需猜测调度时长。 |
| [挂起调用](./restore.test.ts)模拟扣款已写入、服务尚未回包                                                                        | 用写入信号触发保存，子任务仍 active。关闭 Scope 确认中断，再恢复快照。记录依次为 charge、interrupted、charge，父机最终 paid。重启任务可能重复提交同一业务操作。                                                                                   |
| [版本不匹配](./restore.test.ts)时恢复 payment 的 idle 检查点，或从头重放 GO                                                      | 无迁移函数时，版本 2 拒绝版本 1 的快照（E36）。原执行与同版恢复都发出 paid。跳过快照直接在版本 2 重放同一事件，则发出 hold。三次效果 ID 都是 `1:0`，仅按 ID 命中旧日志会错用结果。                                                                |

### 宿主边界与复审条件

当前证据限于同版、可序列化且已稳定的示例状态，以及上述 Durable 批次内捕获的根事件。后者要求宿主保留完整检查点，在新的执行中先执行 `restore` 返回的效果，再从 `waitForEvent` 取消息。它不能补回 Effect Actor 裸快照缺失的收件箱。批次外消息、定时器、重试和存储仍由宿主负责。

升级 XState 或 Effect 适配器、上游修复 #5892 或引入真实持久化宿主时，重跑以上对照。提出可靠恢复承诺前，还需通过以下故障注入验证。

- 在子机回包前后、取信和提交检查点之间强制重启，验证收件箱、转移序号和快照一致，完成事件不丢失也不重复消费。
- 在外部写入前后及回包前中断，验证宿主以稳定业务键去重，未提交的工作能继续，已提交的工作不会重复生效。
- 在恢复与日志重放前校验机器 ID、版本和执行身份。缺失或不匹配时拒绝执行，或经过显式迁移并验证事件、快照与效果对应关系。保持同版重放作为对照。
