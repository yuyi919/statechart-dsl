# TASK-140 · 版本与恢复终审

**PASS。允许核销 AC 1、2、3。未定义 DoD。** 结论限于同一进程内的实验和宿主建议。生产 Store 的职责没有变化。

我在独立工作树终审，已完整阅读 [development.md](development.md) 两轮与 [review.md](review.md) 的计划、复测和结论。基线为已核销的 `77e3baa`，整合候选为 `6d232927a86b5ce23d5d2edee3dfe86975504b3c`。开发从 `9c05682` 起步，首轮 `a972490` 因同名探针退回开发，`fc6e9c5` 保留两组原内容并分离路径，`1446ca3` 补齐组合记录，`2d443bc` 初审通过。CLI 回读 TASK-37、128 均已完成，本项仍在进行，AC 未勾选。

## 合并复核与实测

在仓库根以 Bash 运行，Node 26.15.0、pnpm 12.29.0、Vite+ 1.10.0。全新根依赖及实验依赖分别按自己的锁文件安装。实验为 XState 6.0.0-beta.14、@xstate/effect 1.0.0-beta.6 和 Effect 4.2.1。

```bash
git rev-parse a972490:experiments/xstate-v6/probes/recovery.test.ts 6d23292:experiments/xstate-v6/probes/snapshot-recovery.test.ts
git rev-parse 548205c:experiments/xstate-v6/probes/recovery.test.ts 6d23292:experiments/xstate-v6/probes/recovery.test.ts
git diff --exit-code 1446ca3 6d23292 -- experiments/xstate-v6/probes/{README.md,recovery.md,snapshot-recovery.test.ts}
pnpm exec vp run --concurrency-limit 1 '@stateclause/compiler#build:unit'
(
  cd experiments/xstate-v6
  pnpm install --offline --frozen-lockfile
  pnpm run check
  node --test --test-timeout=15000 probes/{snapshot-recovery,restore}.test.ts
  node --test --test-timeout=15000 --test-name-pattern='#5892' probes/runtime.test.ts
  node --conditions=development --test --test-concurrency=1 --test-timeout=15000 probes/{orchestration,recovery,effect-recovery,snapshot-recovery}.test.ts
)
pnpm exec vp test run --maxWorkers=1 packages/statechart-compiler/tests/{live-machine,runtime/rollback,runtime/live-rule-trace}.test.ts
```

两对 Git 对象分别同为 `fb84c65` 和 `e901384`，矩阵和探针无后续漂移。构建 4/4，隔离实验 3/3 个 IR、22/22 个轨迹、44/44 个探针，严格类型和 shared、dual 两种方案的隔离安装通过。专项 12/12、2/2，开发条件组合 32/32。Live 相关 3 文件 26/26。各组有交叉。

## 逐项裁决

1. **AC 1 通过。** 复核 [原有快照对照](../../../../experiments/xstate-v6/probes/restore.test.ts) 和 [新增探针](../../../../experiments/xstate-v6/probes/snapshot-recovery.test.ts) 前三项。无版本跨名仍能读入 7。有标记的错名、跨版本、路径失效分别得到 E35、E36 和 InvalidSnapshotError。同版和原样迁移都出现 active 且上下文仍为数字，再显式校验才能拒绝。注册迁移在源数据错误时执行转换 0 次，空串被目标约束拒绝，合法转换得到字符串 "7"。核对安装版 `xstate-persist.esm.js` 的 `restoreMachineSnapshot` 和 `machineVersions` 迁移流程，宿主要核验来源、转换后数据和路径。
2. **AC 2 通过。** #5892 的 Effect 裸快照在 1 秒内未推进，稳定后保存可恢复。Durable 批次内完成时，裸快照即使给对序号仍丢完成事件，完整检查点在取信前保留事件。另以初始即完成的子机复测，取信前后快照和序号 1 相同，收件箱从 1 条变为 0 条。取信后没提交就重载，只等到 EMPTY。把 A 交给 B，事件会跟随新会话从 A:1 变 B:1，仍能完成。损坏的 `inbox: [{}]` 则抛 TypeError。与安装版 `xstate-durable.esm.js` 的 restore 重写会话及 waitForEvent 先移出队列一致。后三项均在执行启动效果后才发第二次请求。写前中止、写后去重、写后不去重各写 1、1、2 次，paid 重载没有第三次请求。
3. **AC 3 通过。** [矩阵](../../../../experiments/xstate-v6/probes/recovery.md) 将发布、模型与执行身份分开，列明同版恢复、跨版转换和外部提交的复审条件。核对编译器 `src/runtime/rule-store.ts` 的 createVersionStore、`src/runtime/machine/live.ts` 的 bindCandidate 及 [热替换说明](../../../LIVE-MACHINE.md#热替换与回滚)。按开发记录的 Live 对照，在首次安装后插入非法 `store.apply("machine")`，失败后仍为 1。第二次成功后用 `const pending = store.apply(second)` 排队，立即同步回滚，再 await pending，得到 apply-superseded。当前与最高号为 1、2，重装和独立安装后四次成功序号为 1、2、3、1。模型版本均未声明。运行中、新建和显式恢复的三个实例仍 active，值为 7、"text"、7。只有宿主显式恢复才读入旧数据。

## 额外负例及交接

在实验目录从标准输入执行以下变体，保留请求键，模拟接收方没有保留收据。仅在内存中改变实验，仓内文件未动。

```bash
sed -e '/^    const resumed = start()$/i\    receipts.clear()' \
  -e 's/window: "after write", deduplicate: true, expected: 1/window: "after write", deduplicate: true, expected: 2/' \
  probes/snapshot-recovery.test.ts | node --input-type=module-typescript
```

变体 7/7。写后中止即使启用去重仍写两次，返回 receipt-2。核验时对照原用例的 receipt-1，确认同一业务键还需要持久保留收据与写入结果。受控 STOP 无法证明实际崩溃、并发或存储失败时的可靠性，未验证真实事务或恰好一次。无新增待登记项。整仓门禁由协调者独立执行。
