# TASK-140 独立初审 · 模型兼容与在途任务恢复

## OPEN · 首轮计划

在仓库根运行 `git rev-parse --short=7 HEAD` 和 `pnpm --silent dlx backlog.md@1.57.4 task view TASK-140 --plain`，确认起点为 `9c05682`，任务为 To Do 的 spike，三项 AC 均未勾选。本轮未接收候选，以下复验尚未执行。

## 独立复验

1. **AC 1** 回读 TASK-128、TASK-37。在 `experiments/xstate-v6` 按 `probes/README.md` 安装冻结依赖，运行 `pnpm exec tsc --noEmit -p probes` 和 `node --test --test-timeout=15000 probes/restore.test.ts`。用同名同状态但字段从数字变字符串的模型，对照未声明版本、显式版本不符、迁移及路径失效。分别核对恢复结果、实际字段类型与迁移后校验责任，检查发布序号、模型身份、执行身份能否独立变化。
2. **AC 2** 在同一目录运行 `node --test --test-timeout=15000 --test-name-pattern='#5892' probes/runtime.test.ts`。跟踪裸快照和完整 Durable 检查点中的待收事件、恢复效果顺序、任务启动次数与提交点。以外部写入成功但回包前中断为反例，检查跨重启幂等键是否稳定。单列未做故障注入的窗口。
3. **AC 3** 对照 `docs/LIVE-MACHINE.md` 和 `packages/statechart-compiler/src/runtime/rule-store.ts`，逐格检查支持矩阵的条件、证据和复审触发点。若将同进程往返推作崩溃保证、宣称恰好一次、让 Store 隐式迁移运行中的 Actor，或借研究变更产品契约，退回开发棒。

收到候选后先读同目录 `development.md`，回读任务并核对完整差异，按上述方法独立复测。追加候选 SHA、命令、实测结果与逐项判断，供终审复核。证据无法复现或结论超出证据范围时退回开发棒。

## 第一轮独立初审 · PASS

基线 `9c05682`，候选 `1446ca3a51808c3e633ade4646e99beacbebeb98`。已读 [development.md](development.md) 两轮、[支持矩阵](../../../../experiments/xstate-v6/probes/recovery.md)、新增探针及索引，回读 TASK-140 为 In Progress。前次协调退回原因是两项研究新增同名文件。与已审 `8c5eaeb` 对照，本项只新增或更新任务、研究与实验材料，TASK-137 探针和交接记录未变。新路径内容与 `a972490` 原文件相同，冲突已解决。

### 复验与合并核对

在已有冻结依赖、编译器已按开发记录构建的仓库根运行以下命令。严格类型与全套探针 44/44 通过，恢复专项 12/12，#5892 对照 2/2，TASK-137 单例 1/1，开发条件组合 32/32，宿主专项 26/26。各专项与全套有重叠。

```sh
git diff --check 9c05682 HEAD
git diff --exit-code 8c5eaeb HEAD -- docs/discussions/handoffs/TASK-137 experiments/xstate-v6/probes/{effect-recovery,recovery}.test.ts
test "$(git rev-parse a972490:experiments/xstate-v6/probes/recovery.test.ts)" = "$(git rev-parse HEAD:experiments/xstate-v6/probes/snapshot-recovery.test.ts)"
(
  cd experiments/xstate-v6
  pnpm run check:probes
  node --test --test-timeout=15000 probes/snapshot-recovery.test.ts probes/restore.test.ts
  node --test --test-timeout=15000 --test-name-pattern='#5892' probes/runtime.test.ts
  node --test --test-timeout=15000 --test-name-pattern='terminal cause: action$' probes/recovery.test.ts
  node --conditions=development --test --test-concurrency=1 --test-timeout=15000 probes/{orchestration,recovery,effect-recovery,snapshot-recovery}.test.ts
)
pnpm exec vp test run --maxWorkers=1 packages/statechart-compiler/tests/{live-machine,runtime/rollback,runtime/live-rule-trace}.test.ts
```

### 验收判断

1. **AC 1 通过。** 对照 `restore.test.ts` 和 `snapshot-recovery.test.ts` 前三项。无版本可跨名保留旧数字，同版和空迁移也可能携带错误类型。显式身份或版本不符、失效路径分别有失败对照。注册迁移先拒绝损坏来源，再拒绝空串目标，合法迁移才得到字符串。执行身份另由宿主核实，换成 order-B 仍能消费 A 的完成消息。
2. **AC 2 通过。** 第四项中裸快照补齐序号和取信后保存都得到 working、EMPTY，只有取信前的完整检查点保留完成事件。后三项在旧任务中止后恢复先前检查点，执行启动效果才有第二次请求。写前中止、写后去重、写后不去重分别写入 1、1、2 次，收据序号一致。paid 再恢复无新请求。矩阵明确键与收据的保存责任，区分进程内替身与尚未覆盖的并发、强杀和存储故障。
3. **AC 3 通过。** 对照 `docs/LIVE-MACHINE.md` 热替换章节和 `packages/statechart-compiler/src/runtime/rule-store.ts`。按开发记录的 Live 脚本，在首次成功与第二次安装间增加 `assert.equal((await store.apply("machine")).ok, false)`。失败不占号，回滚后当前与最高版本分别为 1、2，重装得 3，新 Store 得 1。模型版本均未声明。旧实例、新实例与显式恢复实例均 active，值依次为 7、"text"、7。矩阵按同版、跨版和外部写入给出复审条件，未扩张 Store 职责或承诺恰好一次。

终审可优先复核取信与提交之间的窗口及上述失败安装对照。未做真实持久化、崩溃注入或整仓门禁。无新增待登记项。
