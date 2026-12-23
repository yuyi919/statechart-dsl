---
id: TASK-66
title: 语法演进第三阶段 · 实现条件计数策略 count
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-23T18:27:20Z'
updated_date: '2026-12-23T18:28:02Z'
labels:
  - dsl
  - syntax
  - rules
dependencies: []
documentation:
  - docs/adr/0013-count-strategy.md
ordinal: 75000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
承接 DRAFT-11 已批准的计数部分，按 ADR 0004、0008 扩展规则策略。条件命中各贡献 1，保留既有规则证据、名称和旧模型。数值表达式另做隔离验证，always 继续延后。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 count 仅在策略槽改变含义，普通命名兼容。只写条件，要求 number，拒绝兜底、显式结果和 fails。
- [ ] #2 与 fog-harbor 的 progress 和 sum 每臂贡献 1 逐项对照，覆盖空命中、重复条件、绑定、facts、来源及贡献导出。
- [ ] #3 CLI、浏览器零 eval、v6 Pure 与 Effect 保持一致，显式 v5 在写入前拒绝。
- [ ] #4 同步 LSP、TextMate、手册、描述符、系统提示词、示例和导出 Skill，验证补全与诊断。
- [ ] #5 独立复审，完成 build:packages、专项测试、verify 和生成物检查。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 记录 2c898b6 上旧模型、上下文命名与 sum 证据，按 ADR 0004、0008 写短 ADR 0013。2. 用独立 worktree 分工文法及校验、零 eval 与贡献、IR 及双目标编译、LSP 与资料同步。3. 逐项差分并复核计数边界、完整性与兼容性，独立审查后通过工作区验收。数值文法待第一步完成后另作 Draft 实验。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2c898b6 基线下，count 同时作 context 字段、事件、动作、规则名与状态名均无诊断，事件、目标和动作分别指向同名声明。sum 读取 ctx.count 时 true/false 各得 1/0 和 [count#0]/[]。原 progress 五条 Option.Some(_) 均返回 1。改成 strategy count 并省去右值时旧文法报策略及缺少 => 错误。
<!-- SECTION:NOTES:END -->
