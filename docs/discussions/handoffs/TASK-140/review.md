# TASK-140 独立初审 · 模型兼容与在途任务恢复

## OPEN · 首轮计划

在仓库根运行 `git rev-parse --short=7 HEAD` 和 `pnpm --silent dlx backlog.md@1.57.4 task view TASK-140 --plain`，确认起点为 `9c05682`，任务为 To Do 的 spike，三项 AC 均未勾选。本轮未接收候选，以下复验尚未执行。

## 独立复验

1. **AC 1** 回读 TASK-128、TASK-37。在 `experiments/xstate-v6` 按 `probes/README.md` 安装冻结依赖，运行 `pnpm exec tsc --noEmit -p probes` 和 `node --test --test-timeout=15000 probes/restore.test.ts`。用同名同状态但字段从数字变字符串的模型，对照未声明版本、显式版本不符、迁移及路径失效。分别核对恢复结果、实际字段类型与迁移后校验责任，检查发布序号、模型身份、执行身份能否独立变化。
2. **AC 2** 在同一目录运行 `node --test --test-timeout=15000 --test-name-pattern='#5892' probes/runtime.test.ts`。跟踪裸快照和完整 Durable 检查点中的待收事件、恢复效果顺序、任务启动次数与提交点。以外部写入成功但回包前中断为反例，检查跨重启幂等键是否稳定。单列未做故障注入的窗口。
3. **AC 3** 对照 `docs/LIVE-MACHINE.md` 和 `packages/statechart-compiler/src/runtime/rule-store.ts`，逐格检查支持矩阵的条件、证据和复审触发点。若将同进程往返推作崩溃保证、宣称恰好一次、让 Store 隐式迁移运行中的 Actor，或借研究变更产品契约，退回开发棒。

收到候选后先读同目录 `development.md`，回读任务并核对完整差异，按上述方法独立复测。追加候选 SHA、命令、实测结果与逐项判断，供终审复核。证据无法复现或结论超出证据范围时退回开发棒。
