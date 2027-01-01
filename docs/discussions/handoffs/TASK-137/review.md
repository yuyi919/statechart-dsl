# TASK-137 独立初审 · 状态与根级错误恢复

## OPEN · 首轮计划

在仓库根运行 `git rev-parse --short=7 HEAD` 和 `pnpm --silent dlx backlog.md@1.57.4 task view TASK-137 --plain`，确认起点为 `9c05682`，任务为 To Do 的 spike，三项 AC 均未勾选。本轮未接收候选，以下复验尚未执行。

## 独立复验

1. **AC 1** 在 `experiments/xstate-v6` 按 `probes/README.md` 安装冻结依赖，运行 `pnpm exec tsc --noEmit -p probes` 和 `node --test --test-timeout=15000 probes/orchestration.test.ts`。对照纯 transition、原生 Actor 与 Effect Actor 的适用入口，记录同步求值与排队动作抛错前后的状态、上下文、已发生效果和处理器。分开复核子任务拒绝与 onDone 抛错，用仅兄弟区有处理器和两区都有处理器检验来源推断。
2. **AC 2** 对照正常取消和未捕获异常下的 exit、取消信号与实际清理。追问恢复处理器再次抛错、预算耗尽时由谁终止，区分实测和宿主建议。核对 DRAFT-20 的范围，避免把保护性限制包装为可无限重试事件。
3. **AC 3** 对照 `docs/SEMANTICS.md`、编译器的 `src/runtime/machine/lower.ts` 和 `src/v6/emit.ts`，核实短 ADR 或保留现状的依据、最小复现及复审条件。若把上游能力直接承诺给 DSL、改写 invoke.onError、强制补跑 exit 或忽略执行器差异，退回开发棒。

收到候选后先读同目录 `development.md`，回读任务并核对完整差异，按上述方法独立复测。追加候选 SHA、命令、实测结果与逐项判断，供终审复核。证据无法复现或结论超出证据范围时退回开发棒。
