# TASK-137 独立初审 · 状态与根级错误恢复

## OPEN · 首轮计划

在仓库根运行 `git rev-parse --short=7 HEAD` 和 `pnpm --silent dlx backlog.md@1.57.4 task view TASK-137 --plain`，确认起点为 `9c05682`，任务为 To Do 的 spike，三项 AC 均未勾选。本轮未接收候选，以下复验尚未执行。

## 独立复验

1. **AC 1** 在 `experiments/xstate-v6` 按 `probes/README.md` 安装冻结依赖，运行 `pnpm exec tsc --noEmit -p probes` 和 `node --test --test-timeout=15000 probes/orchestration.test.ts`。对照纯 transition、原生 Actor 与 Effect Actor 的适用入口，记录同步求值与排队动作抛错前后的状态、上下文、已发生效果和处理器。分开复核子任务拒绝与 onDone 抛错，用仅兄弟区有处理器和两区都有处理器检验来源推断。
2. **AC 2** 对照正常取消和未捕获异常下的 exit、取消信号与实际清理。追问恢复处理器再次抛错、预算耗尽时由谁终止，区分实测和宿主建议。核对 DRAFT-20 的范围，避免把保护性限制包装为可无限重试事件。
3. **AC 3** 对照 `docs/SEMANTICS.md`、编译器的 `src/runtime/machine/lower.ts` 和 `src/v6/emit.ts`，核实短 ADR 或保留现状的依据、最小复现及复审条件。若把上游能力直接承诺给 DSL、改写 invoke.onError、强制补跑 exit 或忽略执行器差异，退回开发棒。

收到候选后先读同目录 `development.md`，回读任务并核对完整差异，按上述方法独立复测。追加候选 SHA、命令、实测结果与逐项判断，供终审复核。证据无法复现或结论超出证据范围时退回开发棒。

## 第一轮独立初审 · PASS

基线 `9c05682`，开发提交 `548205c`，汇合候选 `a2494d314ec7c54a69a2c07b11314b06d516b434`。已读同目录 [development.md](development.md)、[研究记录](../../2027-01-01-state-error-recovery.md)、实验索引和两份新增探针。回读 TASK-137 为 In Progress，DRAFT-20 仍为 Draft。对照完整差异，除初审计划、任务记录、讨论及隔离探针外无其他改动。`git diff --check 9c05682 HEAD` 通过。

### 独立复测

从仓库根用 Node 26 和 pnpm 12 执行。以下实验严格类型检查通过，全套 37/37，排队动作单例 1/1，开发条件下 25/25。编译器构建 4/4，宿主专项 3 文件 32/32。

```sh
(
  cd experiments/xstate-v6
  pnpm install --offline --frozen-lockfile
  pnpm run check:probes
  node --test --test-timeout=15000 --test-name-pattern='terminal cause: action$' probes/recovery.test.ts
  node --conditions=development --test --test-timeout=15000 probes/{orchestration,recovery,effect-recovery}.test.ts
)
pnpm exec vp run '@stateclause/compiler#build:unit'
pnpm exec vp test run --maxWorkers=1 packages/statechart-compiler/tests/{runtime/replay-limits,live-machine-differential,invoke}.test.ts
```

### 验收判断

1. **AC 1 通过。** 核对 `experiments/xstate-v6/probes/recovery.test.ts` 的轨迹和快照。同步求值失败无写入，纯转移抛错，普通 Actor 从源态恢复，Effect 在源态报错。排队失败时目标值已为 1，两种 Actor 均已写入，只有 Effect 继续执行尾动作。其回执仍为活跃目标态，随后才恢复。并行拒绝同时命中调用和兄弟区。onDone 求值抛错时普通 Actor 触发源态和兄弟区，Effect 终止，排队后抛错则两者都触发目标态和兄弟区。处理位置不足以定位错误来源。
2. **AC 2 通过。** `effect-recovery.test.ts` 通过门控将后台缺陷延至 later，确认释放发生在外层 Scope 结束前。正常取消执行 exit，异常终止未执行。二次同步失败分别报告原错和次错，恢复动作再失败时 Effect 的三次截断由探针设置。根级处理器可接住迭代保护错误。复查 `packages/statechart-compiler/src/runtime/machine/replay/fixture.ts` 的首次超限保留与上述宿主测试，研究明确禁止刷新预算重试。
3. **AC 3 通过。** 核对编译器 `src/language/statechart.langium` 的 InvokeBranch、`src/runtime/machine/lower.ts` 的调用分支与 `src/v6/emit.ts` 调用的 `src/v6/invoke.ts`。按开发记录浏览器脚本复验并向 site 列表增加 `"none"`，调用内与省略分支合法，状态和根级分别在 1:90、1:92 拒绝。研究有最小反例、保留现状依据与复审条件，无语义扩展或强制补跑 exit。

按开发记录的 speed.sc 命令分别传入 seconds 为 0、2，得到 0、2。分母检查仅能规避此处除零，DRAFT-20 仍待裁定有限数异常的传递通道，无新增暂缓项。终审可先重放单例，再对照恢复失败及并行用例。通过范围限于锁定版本的研究证据，未验证外部回滚、进程重启、自定义宿主或整仓门禁。
