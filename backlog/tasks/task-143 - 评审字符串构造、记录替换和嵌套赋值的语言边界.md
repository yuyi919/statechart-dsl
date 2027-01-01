---
id: TASK-143
title: 评审字符串构造、记录替换和嵌套赋值的语言边界
status: Done
assignee:
  - '@codex'
created_date: '2027-01-01T19:15:02Z'
updated_date: '2027-01-01T21:56:23Z'
labels:
  - language
  - design
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/10
  - TASK-129.1
  - packages/statechart-compiler/src/language/statechart.langium
  - DRAFT-40
documentation:
  - docs/SEMANTICS.md
  - docs/DSL-SYNTAX.md
  - docs/discussions/handoffs/TASK-143/development.md
  - docs/adr/0028-construction-and-assignment.md
  - docs/discussions/handoffs/TASK-143/review.md
  - docs/discussions/handoffs/TASK-143/final.md
priority: low
type: spike
ordinal: 149000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
策略模型需要组合标签或更新单个嵌套字段。当前 + 只接受数字，assign 只写顶层字段。将表达力诉求与现有非法写法的诊断优化分开。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 分别以字符串拼接、记录整体替换和嵌套更新的最小模型比较可用写法与候选语义，逐项决定采纳、延后或拒绝。
- [x] #2 评估类型推导、隐式转换、可选字段、别名共享、同一步多次写入及旧快照读取顺序，覆盖 AOT 与零 eval 的反例。
- [x] #3 记录兼容性、验收边界和复审条件。语法采纳前不改变现有合法集合或算术语义。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 查重并核对数值表达式、记录和 assign 现行规则，先写短提案，明确三组最小正反例。
2. 用同一批模型对比生成 Actor 与零 eval 诊断和行为，检查推导、转换、可选路径、别名、多写和读取顺序。
3. 分别记录建议、兼容性及复审门槛，不启用新语法。构建本地包并执行专项、指南、文档、类型、边界和格式检查，整仓验证统一安排。

4. 以 ADR 0028（Draft）记录取舍。使用临时测试消费者严格编译 Pure / Effect 并在禁用字符串代码生成的 Node 下对照浏览器公开入口。对非法写法核实生成器拒绝和位置，不将其作为可运行程序。

5. 合并基线 05078ba 后，复查已有草稿，登记并行区域写同一根的反例与绕法，回读关联。重建本地包，复验本专项、组合后的 CLI 检查及文档，不调整运行语义。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
开发首轮以 9c05682 为基线，ADR 0028 保留 Draft。建议沿用宿主组合标签、完整记录替换与逐层复制，拒绝重载数字加法、隐式转换及原地更新，延后新语法。未改生产语言、手册和生成物。编译器构建 7/7，类型、边界和格式检查通过。9 文件 134 项专项及 5 文件 81 项架构、指南和文档测试通过。17 个非法模型逐一核对 CLI、Live 及生成前拒绝。Pure、Effect、浏览器零 eval 在严格消费者内验证类型、错误、快照和别名，另运行 3 份提案模型。发现并行区域同微步覆盖一个根字段，已复验单写者绕法，开发记录列明证据与决策选项，待统一登记 1 项草稿。保持 In Progress 和 AC 未勾选，整仓门禁、初审及终审另行安排。

开发补记（基线 05078ba）。已查重并登记 DRAFT-40，回读确认来源、影响与待裁定选项。并行区域同一步覆盖同一根字段时可能丢失更新。已复验由一个区域写完整记录可同时保存两处更新，仍需宿主保证基于同一版本。仅记录草稿，未升级为任务或改变运行行为。合并基线构建 7/7，赋值与 CLI 检查 11/11，文档检查 9/9，三份模型、类型、格式和生成物检查均通过。详见 docs/discussions/handoffs/TASK-143/development.md 第二轮。

独立终审 b89f485 核准 AC 1–3。开发、初审和隔离终审各自的复现记录见 docs/discussions/handoffs/TASK-143/。fa65ea2 整仓测试 2001/2001，类型、构建、独立打包、Web 与生成物校验通过。研究验收不代表后续语言提案获准实施。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
TASK-143 已按开发交接、独立初审、隔离终审三阶段核验。验收与边界见 docs/discussions/handoffs/TASK-143/final.md（b89f485）。fa65ea2 整仓测试 2001/2001，类型、构建、独立打包、Web 与生成物校验通过。研究验收不代表后续语言提案获准实施。
<!-- SECTION:FINAL_SUMMARY:END -->
