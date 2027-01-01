# TASK-131 初审 · Live 规则命中证据

## 第零轮 OPEN

独立初审者从 `e67a713` 起步。仓库根运行 `pnpm --silent dlx backlog.md@1.57.4 task view TASK-131 --plain`，确认任务为 To Do，验收项均未勾选。本轮只确定核验方法，尚未收到候选提交，也未运行实现测试。

## 独立验收计划

1. AC1 分别走 Actor 和 initialTransition、transition。让普通守卫和规则路径产生相同终态，只有后者应记录表名、值、臂与 ruleId。再按 A、B、A 调用，核对三条有序记录，检查求值处是否发生额外执行。
2. AC2 对照拒绝守卫与短路跳过、match 已选和未选分支、先命中后抛错。逐一比较求值尝试、最终快照和提交结果，确保拒绝或异常不会伪造成功转移。
3. AC3 在两次转移间插入 snapshot.can，交错运行两个 Actor，回调中嵌套分发，再热更新同名规则。按调用、机器版本比对证据归属。关闭观测后对照原快照与副作用次数。
4. AC4 Node 和浏览器从公开接口运行同一输入，按表、臂和调用次序逐项与 replay 对照，保留重复记录。

沿 `packages/statechart-compiler/src/runtime/machine/` 下的 expressions、live 和 replay/fixture 追踪实际求值与记录边界，对照 `docs/LIVE-MACHINE.md`。若同裁决绕过仍出现命中、重算规则、跨调用串入或只能从内部接口取证，退回开发棒。

## 交接

收到候选后，初审者先读同目录 `development.md`，核对实际起点和完整差异，独立复测后在此追加命令、结果与逐项结论。若开发记录无法定位输入、入口或复现结果，退回开发棒补齐。终审者应从两份记录核实候选版本并重跑以上反例。
