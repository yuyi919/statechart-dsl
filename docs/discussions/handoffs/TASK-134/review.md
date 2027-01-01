# TASK-134 初审记录 · 宿主状态协议与复位效果

## 第 0 轮 · OPEN

独立初审者在基线 `68ce554e87e0c646be98b7ed30b34451e3a58dd8` 开审。已运行 `pnpm --silent dlx backlog.md@1.57.4 task view TASK-134 --plain`，状态为 To Do，三项验收均未勾选。前置 TASK-132 仍为 In Progress，复验时须确认候选包含相应宿主契约。目前仅确定复验范围，未收到本任务候选，尚未运行专项测试。

### 独立复验计划

1. **AC1** 从 `packages/statechart-compiler/src/runtime/contracts/host.ts` 追到 `runtime/machine/live.ts`。同一宿主规则下分别令事件进入目标集合内、集合外及意外终态，再单独改变启动或复位的效果限制。对照诊断类别、事件、目标及效果位置，防止仅凭状态名判定成功。
2. **AC2** 对比初态 Ready 附带动作、RESET 返回 Ready 却触发 write、守卫两侧走向不同目标和正常决策。用计数并抛错的合成宿主回调检测误执行，分别核对调用次数为零、效果报告及源码定位。正常样本应无误报。
3. **AC3** 让宿主更换裁决枚举，只提供一个守卫分支的输入，另测缺失输入或不支持路径。核对结果和 `docs/LIVE-MACHINE.md` 是否区分静态约束与单次场景。写死应用枚举、执行真实回调或将未覆盖路径标为已证明均须退回。

### 交接与退回

收到候选后先读同目录 `development.md`，记录实际起点和候选 SHA，核对完整差异及调用方。复验从 `pnpm exec vp test run packages/statechart-compiler/tests/runtime/host-contract.test.ts --maxWorkers=1` 开始，另跑候选新增用例和上述独立场景。任一验收不符、无法定位或无法依交接记录重现时，退回开发棒并记录最小复现。终审须按同一候选核对后续逐项实测，本轮不计通过。
