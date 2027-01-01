# TASK-129.3 独立审查 · outline 能力边界

OPEN · 基线 `e67a713`。仅记录审查计划，尚未接收候选提交。

## 验收与反例

在同一带 context 和守卫的模型上分别验证静态有效、outline 报 UNSUPPORTED_STRUCTURE 且 definition 为空、XState 生成后实际按事件转移。逐条比对 XSTATE-COVERAGE。

对照简单可投影模型和非法输入，检查静态错误与纯数据投影受限在工具返回中的区别。

## 判退与交接

替换模型才能执行、仅检查生成文本、把 dataOnly 当作可执行性判断或混淆错误分类时退回。

收到通知后先读同目录 `development.md`，再独立核查提交差异、调用方与实测。若交接不足以定位改动或复现验收，退回开发补证。每轮记录候选版本、命令、结果、风险、判定和下一棒要求。

## 第一轮独立初审

先读本项 `development.md`，对照基线 `e67a713`、开发提交 `9208fd9`、汇合候选 `0d3b48b`。核查 XSTATE-COVERAGE 手册与 structure 测试。沿 `agent-tools.ts` 确认文件 ok 取决于错误计数，`structure.ts` 在源文件错误和不支持投影两条分支均返回空定义，使用不同诊断码。没有修改生成器。

- AC 1 通过。Node 26.15.0、pnpm 12.29.0 运行 `pnpm run build:packages` 后执行开发记录的 Node 脚本。手册同一 Gate 经 CLI 校验与 outline 均为 true、无文件诊断。三项 UNSUPPORTED_STRUCTURE 分别位于 2:3、6:5、7:5，dataOnly 为 false，definition 为 null。生成的 gate.machine.ts 经真实 Actor 得到 waiting/active/false、waiting/active/true、ok/done/true。
- AC 2 核对简单 Demo、未知目标与缺数组初值。后两者都检查 CLI 非零退出、错误原因及未写入文件，分别对应 INVALID_SOURCE 和 UNSUPPORTED_STRUCTURE，可区分校验失败和生成失败。

**AC 2 通过，PASS，交终审。** 用 TASK-129.1 初审末尾的 13 文件命令联测，两次的 `structure`、`outline-contracts` 和 `generate-target` 都通过。两次联测各有 2、5 项其他既有测试超时，复验见 TASK-129.2。此项可单独运行 `pnpm exec vp test run packages/statechart-compiler/tests/{structure,outline-contracts,generate-target}.test.ts`。仅验证可信单机，终审请重跑手册的真实 Actor 并对照无初值的生成失败。
