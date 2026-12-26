---
id: TASK-84
title: 将规则守卫作为短路布尔表达式的叶子
status: Done
assignee: []
created_date: '2026-12-26T14:41:09Z'
updated_date: '2026-12-26T14:47:56Z'
labels:
  - dsl
  - guards
  - xstate
dependencies:
  - TASK-83
priority: medium
ordinal: 91000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
落实 DRAFT-13 的混合守卫部分，在 TASK-83 白天基线上联合设计 DRAFT-17，保留规则守卫的显式兜底。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 ADR 0017 先定义混合守卫与多事件的组合边界，保留旧宿主调用、生命周期载荷与静态错误。
- [x] #2 在原守卫位置支持 ruleset 引用、分组和取反，校验所有叶子，保持顺序短路与重复求值语义。
- [x] #3 严格 TS、双入口真实 Actor、零 eval 规则、LSP、手册、提示词及导出 Skill 同步，轮麦基线与混合版一致。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 记录 ADR 0017 及交叉对照。
2. 调整文法、校验、IR、v6 发射，覆盖生命周期和不求值分支。
3. 同步编辑器与示例，对照 6 条和 3 条写法，执行专项与工作区验证。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
ADR 0017 在文法变更前记录。守卫的规则引用进入布尔树，IR 仍保留旧宿主调用形状，计时和调用的规则输入只含 type。五组守卫专项 70 项通过，逐条与混合两种写法每种每端各 12 例，验证调用、回执和规则轨迹。测试覆盖两端重复引用、未读参数、生命周期、名字冲突与 LSP。生成 TextMate 后关键词表无变化。首轮全量发现旧计数 117 和 Node 测试未 await，改为实际 116 条解析规则并增加组合守卫覆盖项及语料。重跑 pnpm run verify 34/34，109 文件 1115 测试通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
混合守卫通过完整验证，DRAFT-13 只留穷尽证明。TASK-85 接续多事件对照。
<!-- SECTION:FINAL_SUMMARY:END -->
