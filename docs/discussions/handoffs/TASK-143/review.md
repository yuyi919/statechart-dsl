# TASK-143 独立初审 · 字符串构造、记录替换与嵌套赋值

## OPEN · 首轮计划

在仓库根运行 `git rev-parse --short=7 HEAD` 和 `pnpm --silent dlx backlog.md@1.57.4 task view TASK-143 --plain`，确认起点为 `9c05682`，任务为 To Do 的 spike，三项 AC 均未勾选。本轮未接收候选，以下复验尚未执行。

## 独立复验

1. **AC 1** 回读 TASK-129.1，按 `docs/DSL-SYNTAX.md`、`docs/SEMANTICS.md` 和 `packages/statechart-compiler/src/language/statechart.langium` 核对三组最小模型。逐组重放当前可用写法和非法输入，记录诊断阶段、位置或运行值。检查字符串拼接、记录整体替换、嵌套更新各有候选语义、采纳或延后或拒绝的建议及依据。
2. **AC 2** 运行 `pnpm exec vp test run packages/statechart-compiler/tests/{numeric-syntax,assignment-actor,rule-differential}.test.ts --maxWorkers=1`，另对候选材料逐例复核。用数字与字符串混合、缺失可选字段、两字段共享同一记录、同一步重复写和交换读写顺序，检查类型推导、隐式转换、别名污染与旧快照读取。对照 AOT 和零 eval 的结果或拒绝阶段，明确哪些仅属设计推演。
3. **AC 3** 对照 `docs/adr/0014-numeric-expressions.md` 检查旧模型兼容性、验收边界和复审条件。将诊断改进和新增合法写法分开核实。若遗漏任一独立决策、把建议当成已采纳契约、未经审批扩大合法集合或改变算术含义，退回开发棒。

收到候选后先读同目录 `development.md`，回读任务并核对完整差异，按上述方法独立复测。追加候选 SHA、命令、实测结果与逐项判断，供终审复核。证据无法复现或结论超出证据范围时退回开发棒。

## 第一轮独立初审 · PASS

已读同目录 [development.md](development.md) 两轮、[ADR 0028](../../../adr/0028-construction-and-assignment.md)、专项与严格消费者。核对首轮 `9c05682..add7ddb`、补记 `05078ba..0fd8ccf` 和主线 `77e3baa` 至合并候选 `fa65ea20cca237d0a9208e53787a133c284e2c64`。合并未改提案与两份测试，TASK-137、140 的隔离探针不参与编译器行为。回读 TASK-143 为 In Progress，DRAFT-40 已登记并回链，DRAFT-30 仍处理显式 undefined 的值语义。

### 独立复测

在仓库根使用已安装的冻结依赖执行下列命令。构建 4/4，六文件 50/50，差异检查通过。

```sh
pnpm exec vp run --concurrency-limit 1 '@stateclause/compiler#build:unit'
pnpm exec vp test run packages/statechart-compiler/tests/{runtime/assignment-boundaries,cli/check-generated,numeric-syntax,assignment-actor,rule-differential}.test.ts tests/docs-drift.test.ts --maxWorkers=1
git diff --check 77e3baa HEAD
pnpm --silent dlx backlog.md@1.57.4 draft view DRAFT-40 --plain
```

1. **AC 1 通过。** 另按开发记录的 Node 禁用字符串代码生成方法，提取草案三份模型经浏览器入口执行。均到 done，分别得到 zone-北、无 note 的 B 记录、分数 7 且 previous 为 2。将三个赋值分别改为 `label = "zone-" + event.text`、`row = {name: "X",score: 3}`、`board.stats.score = 7`，依次得到两条 numeric-operand 和一条 value-type-mismatch、assign-record-literal、nested-assign-target。草案分别拒绝算术重载、沿用完整记录替换、延后路径写入，说明显式构造和字面量的复议条件。
2. **AC 2 通过。** 核对 `tests/runtime/assignment-boundaries.test.ts` 的 17 个拒绝输入及同名消费者。CLI 和 Live 对照诊断位置，生成失败无输出目录。严格双入口消费者对比推导、已有 concat 绑定、缺键与空串、算术优先级和动态错误。逐层复制时转移动作读 2、目标实参为 2、入口上下文为 7。浅复制反例由宿主在发送前修改共享对象。核对编译器 `src/v6/emit.ts` 的 renderEdge 和 `src/runtime/machine/lower.ts` 的 take，均按边捕获旧值。
3. **AC 3 通过。** ADR 仍为 Draft，列明旧名称绑定、类型、跨端验收和回退条件。未改变合法集合、算术或现有诊断。研究通过不代表采纳新语言或裁定区域写入顺序。

### DRAFT-40 的影响与复核

`src/language/transition-values.ts` 的 checkEffect 按边建立 written。Pure、Effect、Live 的 BOTH 交换载荷后仍只保留第二份，COMMIT 单写者可保留两处更新。终审可在上述 Live 脚本中改用专项的 Regions 模型，每例新建 Actor，设 seed 为 A（分数 7、上限 9），B 为分数 2、上限 5。实测 BOTH 传 A、B 得 B，传 B、A 得 A，左右均读 7。COMMIT 传合成的 7、5 得 7、5，传过期 B 则退回 2、5。绕法仍要求宿主协调版本。说明风险、静态预警或确定冲突时报错留待草稿裁定。无新增待登记项。未操作浏览器界面或 VS Code，未跑整仓门禁。
