---
id: TASK-69
title: 语法演进第三阶段 · 实现有限数运算并明确带值规则臂边界
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-24T12:59:22Z'
updated_date: '2026-12-24T12:59:38Z'
labels:
  - dsl
  - syntax
  - rules
  - compiler
dependencies: []
documentation:
  - docs/adr/0014-numeric-expressions.md
ordinal: 78000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
维护者已采纳 ADR 0014 的数值契约和文法，承接 DRAFT-11、TASK-67。仅在 TASK-68 收口的 IR → XState v6 管线上实施。排除数字分隔符、always、字符串拼接、三元表达式和用户泛型。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 采纳 ADR 0014，带值规则后续条件要求 |，提供迁移诊断并迁移 4 个测试文件的 18 处旧语法。保留首臂、_ 和原有 count、match、choice。
- [ ] #2 仅对有限 number 运算和聚合。拒绝非有限字面量、静态已知零除数。动态错误带位置和可用 ruleId，除零、非有限值及逐次累加溢出中止。负零归一。
- [ ] #3 小数、负字面量、一元取负和四则运算按优先级左结合。运行时槽位、静态禁区、纯值分组、模式绑定和旧模型均按决策校验。
- [ ] #4 CLI、零 eval、v6 Pure 与 Effect 差分验证，覆盖错误退出、短路、轨迹、Actor 和隔离消费。
- [ ] #5 更新 LSP、TextMate、示例、手册、描述符、系统提示词和导出 Skill。正式测试覆盖旧实验，独立复审与构建、verify、生成检查通过。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 记录 1ede4be 的旧分臂与异常基线并采纳 ADR 0014。先写失败用例和有限数契约。2. 独立工作树并行实现零 eval、CLI、IR 与 v6 发射、迁移和编辑器，主树实现文法、类型与语义检查。3. 对照所有旧模型、动态和静态边界，补手册与独立 Skill，验证真实 Pure/Effect Actor 与隔离包。4. 独立审查，运行包构建、全量 verify、生成检查，回读并推送。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
已用清理后的旧文法保存 30 份 .sc 的分臂，含 30 个带值规则共 91 臂。真实 CLI 对两项 1e308 的 sum 返回退出码 0、ok:true 和 value:null。
<!-- SECTION:NOTES:END -->
