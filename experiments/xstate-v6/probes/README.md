# v6 上游边界探针

从仓库根目录运行。与[隔离实验](../README.md)共用锁文件。实测 Node 26.15.0、pnpm 12.29.0、TypeScript 7.1.2、XState 6.0.0-beta.14、@xstate/effect 1.0.0-beta.6、Effect 4.2.1。

```sh
cd experiments/xstate-v6
pnpm install --frozen-lockfile
pnpm run check:probes
```

测试固定当前依赖的行为，包括已经观察到的限制。升级 XState 或 Effect 后若断言失败，先复查实际行为及受影响的宿主契约，再决定是否更新基线。直接用 Node 跑 TypeScript 会跳过类型检查。

## 异步编排与恢复（TASK-128）

在 `experiments/xstate-v6` 单独复查 [#10 的上游假设](https://github.com/yuyi919/stateclause/issues/10#issuecomment-8288494299)。

```sh
pnpm exec tsc --noEmit -p probes
node --test --test-timeout=15000 probes/orchestration.test.ts probes/restore.test.ts
```

[编排探针](./orchestration.test.ts)直接使用原生机器配置。表中的 state 和 root 级 `onError` 仅用于验证上游，当前 `.sc` 只支持 `invoke` 内的 `onError`。

| 触发条件                                        | 当前版本的观察                                                                                                                                                                     |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 同步转移抛出 `RangeError`                       | `createActor` 优先转到本地恢复态，没有本地处理器时转到根级指定的恢复态。纯 `transition()` 抛出原异常。`createEffectActor` 的 `sendAndAwait` 返回后快照为 `error`，仍保留原状态名。 |
| 转移提交后，排队的动作抛错                      | 两种 Actor 都由目标状态的处理器恢复。                                                                                                                                              |
| 只有左侧并行区抛错                              | 仅右侧声明处理器时右侧恢复，左侧停在原状态。两侧都有处理器时两侧都恢复。不能用处理器的位置推断错误来源。                                                                           |
| 子任务拒绝或处理完成值时抛错                    | 两种 Actor 都用调用级 `onError` 处理拒绝。`onDone` 中的异常由 `createActor` 的状态级处理器接住，Effect Actor 终止。                                                                |
| 有任务在途时发生未捕获异常                      | `createActor` 发出取消信号，未运行 `exit`，后续 `CANCEL` 无效。正常取消时先运行退出动作，再发出取消信号。实际工作能否停止取决于宿主是否响应信号。                                  |
| 取消后重入，再用旧 ID 调用 `simulate.childDone` | ID 相同、会话不同，旧结果仍能完成新任务。回放需按调用实例核对结果。模拟模式也会启动真实调用，探针只绑定本地替身。                                                                  |
| 调用在 10 ms 超时，状态在 20 ms 超时            | 离开状态会清理子任务并取消状态计时器。无目标的调用超时分支保留子任务，直到状态超时才清理。                                                                                         |

[TASK-137 的恢复评估](../../../docs/discussions/2027-01-01-state-error-recovery.md)用[同一批动作](./recovery.test.ts)比较提交前后的快照和已生效的写入，并用[Effect 探针](./effect-recovery.test.ts)验证迟到的动作失败与取消清理。两种 Actor 到达相同恢复态时，实际执行的动作仍可能不同。

[快照探针](./restore.test.ts)对 `getPersistedSnapshot()` 做 JSON 往返后调用 `restoreActor`。

- 同名同状态且无版本和上下文校验时，新初始化器将 `n` 改为字符串，恢复仍接受旧数字。显式版本不符得到 E36，缺少原状态得到 `InvalidSnapshotError`。显式迁移可转换上下文并重新写入模型版本。
- 嵌入快照的注册子机可按来源名称恢复，静态内联子机也可按活跃状态中唯一的调用 ID 恢复。两者恢复后都能完成并推动父机转移。这里没有验证远程引用或动态选择的匿名逻辑。

## CLI 和服务推导

- [CLI](./cli.test.ts) 将两台机器经 `machineToJSON` 写入临时目录，运行已安装的 xstate 命令。数据转移通过 `validate`，`simulate` 依次得到 idle、paid，未验证运行时载荷或执行副作用。函数转移在 `/states/idle/on/GO` 产生 `@code`，两条命令均退出 1 并返回 `EVALUATOR_REQUIRED`。保留真实 Actor 测试。
- [深度](./depth.test.ts) 从根机沿内联 `invoke.src` 逐边计数，计入最后一次调用 Effect 逻辑。d10 → … → d1 → charge 共 10 台机器、10 条边。`RequirementsFrom` 推导出 Gateway，缺服务时宿主调用无法通过类型检查。再包一层 d11 就推导成 `never`，缺服务仍能编译。运行时显式注入，两条链各调用一次服务。仅 Effect 目标需在生成前拒绝超过 10 条边的此类链。该结果不衡量状态节点嵌套深度。

## Effect 运行结果

- [#5890](https://github.com/statelyai/xstate/issues/5890) 在[两次独立运行](./runtime.test.ts)中，自发 TICK 上限均为 1501。首个 TICK 进入运行态并启动 `after`，外部 `Effect.timeout` 在收到首个 TICK 的回执后开始计时，避免把启动延迟算进事件流。两种 5 ms 计时器都应在流量结束前触发，只断言 `0 < count < 1501`。
- [#5867](https://github.com/statelyai/xstate/issues/5867) 的[三级停止测试](./stop.test.ts)借助 Node 实验性模块模拟，按[上游用例](https://github.com/statelyai/xstate/blob/next/packages/xstate-effect/src/stop.test.ts)仅延迟同级 slow 的 durable startActor，保留真实执行队列。外部 stop 返回时根机与中间机均已停止，孙级回调已清理一次，随后才放行。此项取消能力是本轮必要条件。

## 恢复边界（TASK-37）

[TASK-140 的支持矩阵](./recovery.md)补测同版上下文漂移、迁移前后校验、执行身份错配及在途写入去重。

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
