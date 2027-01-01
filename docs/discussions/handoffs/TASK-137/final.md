# TASK-137 · 状态与根级错误恢复终审

**PASS。允许核销 AC 1、2、3。未定义 DoD。** 本次通过的是保留现状的研究依据。未批准扩展 `onError`，也未批准补跑 `exit`。

我是独立终审者，从已核销基线 `77e3baa` 对照全新工作树中的整合候选 `6d232927a86b5ce23d5d2edee3dfe86975504b3c`。已完整阅读 [development.md](development.md) 和 [review.md](review.md)，复核了开发起点 `9c05682`、提交 `548205c` 及初审 `8c5eaeb`。TASK-140 合并时另存同名文件，本项两份探针及两份交接记录相对初审均无差异。CLI 回读 TASK-128 已完成，本项仍为 In Progress，验收项未勾选。

## 独立复现

Linux，Node 26.15.0，pnpm 12.29.0，Vite+ 1.10.0。仓库根已按锁文件全新离线安装。实验另装冻结依赖，XState 6.0.0-beta.14、@xstate/effect 1.0.0-beta.6、Effect 4.2.1。从根目录用 Bash 运行。

```bash
git diff --exit-code 8c5eaeb 6d23292 -- docs/discussions/handoffs/TASK-137 experiments/xstate-v6/probes/{recovery,effect-recovery}.test.ts
pnpm exec vp run --concurrency-limit 1 '@stateclause/compiler#build:unit'
pnpm exec vp run audit:boundaries
(
  cd experiments/xstate-v6
  pnpm install --offline --frozen-lockfile
  pnpm run check:probes
  node --test --test-timeout=15000 --test-name-pattern='terminal cause: action$' probes/recovery.test.ts
  node --conditions=development --test --test-concurrency=1 --test-timeout=15000 probes/{orchestration,recovery,effect-recovery,snapshot-recovery}.test.ts
)
pnpm exec vp test run --maxWorkers=1 packages/statechart-compiler/tests/{runtime/replay-limits,live-machine-differential,invoke}.test.ts
node scripts/check-generated.mjs
```

编译器 4/4，结构粗筛 0 新增、21 存量、0 过期。另查扫描范围外的实验只用库的公开入口。严格类型及 44/44 探针通过，排队失败单例 1/1，开发条件组合 32/32，已停止实例拒收 CANCEL 的提示符合预期。宿主 3 文件 32/32，生成物无漂移。专项有重叠，不相加。

## 逐项裁决

1. **AC 1 通过。** 对照 [提交及并行用例](../../../../experiments/xstate-v6/probes/recovery.test.ts) 的成功轨迹。同步抛错时纯转移抛出原错，普通 Actor 在源态读到 0 并恢复，Effect 在源态终止，已排队写入均未发生。动作抛错时纯转移只返回三个效果，两个 Actor 都已写入并提交 1。普通 Actor 跳过尾动作，Effect 执行尾动作，回执仍是活跃目标态，随后才恢复。左区拒绝时调用分支和兄弟区都收到 job。左区 onDone 求值抛错时普通 Actor 命中源态和兄弟区，Effect 终止。将抛错放入队列，两者均命中目标态和兄弟区。执行错误只有 type、error 两个可枚举字段，无法从接收方还原唯一来源。
2. **AC 2 通过。** 同步恢复再次失败，普通 Actor 报首错，Effect 报次错。排队恢复再失败时，Effect 的三次截断来自探针。[后台与释放用例](../../../../experiments/xstate-v6/probes/effect-recovery.test.ts) 把失败放行推迟到 later，证实接收状态可变化。正常取消执行一次 exit，异常终止跳过 exit，子任务在外层 Scope 结束前释放。原生根级能吞下迭代保护，核对编译器 `src/runtime/machine/replay/fixture.ts` 的 `exhausted` 和宿主专项，回放保留首次超限，Live 超限实例不再消费事件。[研究结论](../../2027-01-01-state-error-recovery.md) 明确要求停止本次请求，不能刷新额度重试。
3. **AC 3 通过。** `src/language/statechart.langium` 的 InvokeBranch、`src/runtime/machine/lower.ts` 的调用构造和 `src/v6/emit.ts` 委托的 `src/v6/invoke.ts` 一致。只在调用中接受失败分支。研究提供单例和重新评审的前提，候选未改生产源码。按开发记录的禁用动态代码生成脚本复测，省略和仅调用内合法，状态及根级在 1:90 和 1:92 拒绝。另将调用及状态同时加上相同分支，错误落在第二个 onError 的 1:108。合法调用用 `loadLiveMachine(source, {actors: {job: async () => 7}})` 启动普通 Actor，完成于 Done。把 job 改为抛出 RangeError 则完成于 Failed。

## 风险与交接

按 [Live 清理示例](../../../LIVE-MACHINE.md#取消和求值异常时回收宿主资源) 在编译器目录用 `node --disallow-code-generation-from-strings --input-type=module` 运行原代码块，得到 Cancelled done 和 Loading error，均只释放一次。CLI 回读 **DRAFT-20** 仍为 Draft。按开发记录执行 speed.sc，seconds 为 0、2 时分别命中 speed#0 和 speed#1，结果为 0、2。预检可避开该处零除，其他非有限值仍可能失败，是否进入 Effect 类型化失败通道另议。

复核时先跑单例，再将回执和最终快照、释放和退出次数分开对照。外部补偿、进程重启和自定义宿主不在实测范围。未新增暂缓项。整仓门禁由协调者独立执行，本记录只证明上述专项。
