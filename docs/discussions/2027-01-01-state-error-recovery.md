# TASK-137 · 状态和根机能否统一恢复执行错误

**建议保留现状。** 当前 `.sc` 只在 `invoke` 内处理调用失败。即使两种 Actor 最后都显示“已恢复”，实际执行的动作也可能不同。在转移上排入写入、抛错、尾动作三个回调，普通 Actor 只执行前两个，Effect Actor 执行了全部三个。把同一条边重跑一遍可能重复写入。这份研究记录没有增加语言能力。

## 最小复现

基线 `9c05682`，沿用 [TASK-128](../../experiments/xstate-v6/probes/README.md#异步编排与恢复task-128) 的独立锁文件。Linux、Node 26.15.0、pnpm 12.29.0、TypeScript 7.1.2、XState 6.0.0-beta.14、@xstate/effect 1.0.0-beta.6、Effect 4.2.1。从仓库根运行，第一条测试只重放上述反例。

```sh
cd experiments/xstate-v6
pnpm install --frozen-lockfile
node --test --test-timeout=15000 --test-name-pattern='terminal cause: action$' probes/recovery.test.ts
pnpm run check:probes
```

[提交与并行探针](../../experiments/xstate-v6/probes/recovery.test.ts)使用原生配置，故意在不同阶段抛出同一个 `RangeError`。提交指机器采用新状态和上下文，外部写入以追加内存记录模拟。纯 `transition()` 只计算快照和待执行效果。它与用 `createActor` 启动生成的 Pure 机器是两种不同的执行方式。

| 触发位置                             | 纯转移                                                 | 普通 Actor                                     | Effect Actor                                                              |
| ------------------------------------ | ------------------------------------------------------ | ---------------------------------------------- | ------------------------------------------------------------------------- |
| 成功对照                             | 返回 `after, n=1` 和三个效果，原快照仍为 `before, n=0` | 三个动作顺序执行                               | 三个动作顺序执行                                                          |
| 已排入写入，在返回新状态前抛错       | 抛出原异常，无返回元组                                 | 源态处理器读到 0，转入 `recovered`。无写入     | 回执为 `before, n=0, error`。无写入                                       |
| 第二个排队动作抛错                   | 结果同成功对照，无实际写入                             | 已写入，跳过尾动作。目标态读到 1，恢复后仍是 1 | 回执为 `after, n=1, active`。写入与尾动作均已执行，随后目标态处理并保留 1 |
| 上一行的目标处理器同步再抛第二个错误 | 不运行处理器                                           | 终止在 `after, n=1`，订阅与快照报告第一个错误  | 终止在 `after, n=1`，快照报告第二个错误                                   |

[前置探针](../../experiments/xstate-v6/probes/orchestration.test.ts)另证实单区普通 Actor 在同步失败时优先选择本地处理器，缺失时才用根级。表中再次失败时，已声明的根级兜底没有接手。若恢复分支**排入另一个会抛错的动作**，普通 Actor 只尝试一次，Effect Actor 会再次处理错误。探针在第 3 次显式转入 `cutoff`，该上限由实验设置。

[Effect 后台动作](../../experiments/xstate-v6/probes/effect-recovery.test.ts)沿用[发射器](../../packages/statechart-compiler/src/v6/effect.ts)的传参方式。审计动作捕获旧值 0，`GO` 已提交 `after, n=1`，再发 `NEXT` 进入 `later`，此时才放行 `Effect.die`。收到 `EffectFailure` 的是 `later` 的处理器。单次 `sendAndAwait` 回执不能证明后台工作完成。

## 调用与并行区

左右两区均在 `ready`，只有左区调用 `job`。纯初始化返回创建、启动效果，任务启动次数为 0。实际运行两种 Actor 时各调用一次。

- 成功交付 7 时只走左区 `onDone`，右区保持原状。子任务拒绝时，左区 `invoke.onError` 与右区状态处理器都收到了带 `actorId=job` 的 `xstate.error.actor`。左区状态处理器没有收到。若把原生状态处理器直接暴露给 DSL，同一拒绝可能在两区触发补偿。
- 在左区 `onDone` 求值时抛错，普通 Actor 的左区源态和右区一起处理。Effect Actor 以原来的两个 `ready` 终止。改为 `onDone` 排入的动作抛错，两种 Actor 都由左区目标态和右区一起处理。这两种执行错误均未回到调用级分支。实际收到的 `xstate.error.execution` 只有 `type` 和 `error` 两个可枚举字段，无法据此确定来源路径。
- 保持[现有失败语义](../SEMANTICS.md#查询与失败)。成功返回 `Result.Err` 仍由 `onDone` 分流。Pure 拒绝值为 `unknown`，Effect 任务的业务失败、缺陷和自中断分别保留 `Fail`、`Die`、`Interrupt` 原因。不得把所有 `EffectFailure` 视作可重试的业务拒绝。独立规则求值没有状态恢复分支，DRAFT-20 仍单独跟踪 `$finite` 的异常分类。

## 取消与保护性停止

正常 `CANCEL` 离开调用状态时执行一次 `exit` 并取消任务。父机取消不补发调用结果。未处理的同步失败终止实例，状态名可能不变，后发 `CANCEL` 无法再清理。普通 Actor 发出中止信号，Effect 子任务在外层 Scope 关闭前已执行一次释放，异常路径均未执行 `exit`。宿主应响应信号，用 Scope 或[按实例幂等释放](../LIVE-MACHINE.md#取消和求值异常时回收宿主资源)管理资源。资源释放无法撤销外部写入。保留业务幂等键或显式补偿，避免补跑可能再次收费或发送消息的 `exit`。

让每次 `GO` 累加计数并最多再触发 8 次，另将 `maxIterations` 设为 4。纯转移抛出 `InfiniteTransitionError`，Effect Actor 终止，普通 Actor 的原生根级处理器却可转到活跃的 `caught`。两种 Actor 的计数都保留为 0。因此即便只开放根级也会改变保护边界。

- [Live 规则预算](../../packages/statechart-compiler/tests/live-machine-differential.test.ts)耗尽时保留 `RuleStepLimitError`。单独查询可另起一次，转移内的失败使实例终止。AOT 没有同一套解释器步数计费。
- [离线回放](../../packages/statechart-compiler/tests/runtime/replay-limits.test.ts)保留 `step-limit`、原因、用量、上限与已完成轨迹。提高累计工作预算仍受单步 10,000 次迭代限制。机器与表达式耗尽由[宿主](../../packages/statechart-compiler/src/runtime/machine/replay/fixture.ts)记住首次失败。对源码长度、命令、计时回调、机器工作、表达式及内部迭代限制，都须停止本次请求，禁止转为业务事件、重置额度或在恢复中重试。

## 取舍与复审条件

1. **保留调用级恢复，推荐。** 可预期失败用返回值分流或声明调用失败，宿主对可重试原因设次数和时间上限。代价是普通求值错误仍需由调用方捕获或订阅，不能统一跳到模型内的错误态。
2. **透传原生状态或根级处理器。** 接入代码少，但只在限定执行器及触发阶段成立。即使限定为排队动作，也无法保证后续动作、兄弟区和再次失败行为一致。
3. **将可恢复范围限制在提交前的显式业务结果。** 可以避开已提交效果的回滚问题。引入新语义前仍需确定失败类型、唯一归属、原始原因与二次错误表示，并证明相对现有 `Result` 的收益。未授权实施。

升级 XState、Effect 或适配器，或宿主能给出错误阶段、来源状态与调用实例时，重跑上述反例。重议前需用短 ADR 明确并行冲突、迟到错误和二次失败的处理权。对 AOT Pure、Effect、Live、纯计算及回放逐项验证状态、动作次数、原因、取消与预算，尤其要证明一次故障不会重复补偿、重入恢复或刷新限额。未满足时沿用现有边界。本实验没有验证外部服务回滚、进程重启或自定义执行器。
