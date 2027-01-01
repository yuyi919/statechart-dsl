# TASK-143 独立初审 · 字符串构造、记录替换与嵌套赋值

## OPEN · 首轮计划

在仓库根运行 `git rev-parse --short=7 HEAD` 和 `pnpm --silent dlx backlog.md@1.57.4 task view TASK-143 --plain`，确认起点为 `9c05682`，任务为 To Do 的 spike，三项 AC 均未勾选。本轮未接收候选，以下复验尚未执行。

## 独立复验

1. **AC 1** 回读 TASK-129.1，按 `docs/DSL-SYNTAX.md`、`docs/SEMANTICS.md` 和 `packages/statechart-compiler/src/language/statechart.langium` 核对三组最小模型。逐组重放当前可用写法和非法输入，记录诊断阶段、位置或运行值。检查字符串拼接、记录整体替换、嵌套更新各有候选语义、采纳或延后或拒绝的建议及依据。
2. **AC 2** 运行 `pnpm exec vp test run packages/statechart-compiler/tests/{numeric-syntax,assignment-actor,rule-differential}.test.ts --maxWorkers=1`，另对候选材料逐例复核。用数字与字符串混合、缺失可选字段、两字段共享同一记录、同一步重复写和交换读写顺序，检查类型推导、隐式转换、别名污染与旧快照读取。对照 AOT 和零 eval 的结果或拒绝阶段，明确哪些仅属设计推演。
3. **AC 3** 对照 `docs/adr/0014-numeric-expressions.md` 检查旧模型兼容性、验收边界和复审条件。将诊断改进和新增合法写法分开核实。若遗漏任一独立决策、把建议当成已采纳契约、未经审批扩大合法集合或改变算术含义，退回开发棒。

收到候选后先读同目录 `development.md`，回读任务并核对完整差异，按上述方法独立复测。追加候选 SHA、命令、实测结果与逐项判断，供终审复核。证据无法复现或结论超出证据范围时退回开发棒。
