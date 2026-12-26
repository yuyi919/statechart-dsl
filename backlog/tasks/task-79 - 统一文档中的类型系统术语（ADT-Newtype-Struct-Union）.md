---
id: TASK-79
title: 统一文档中的类型系统术语（ADT / Newtype / Struct / Union）
status: Done
assignee:
  - '@codex'
created_date: '2026-12-26T06:57:10Z'
updated_date: '2026-12-26T07:28:50Z'
labels:
  - docs
  - types
  - terminology
dependencies: []
references:
  - docs/DSL-SYNTAX.md
  - packages/statechart-compiler/prompts/statechart-system-prompt.md
  - skills/stateclause/SKILL.md
priority: low
type: docs
ordinal: 86000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
统一面向读者和 Coding Agent 的类型名称，区分概念与写进模型的语法。只调整 `docs/`、`packages/statechart-compiler/prompts/statechart-system-prompt.md` 和独立 `skills/stateclause/` 中的文档表述，保留现有 `.sc` 写法与语义。

- `data` 声明称为 **ADT**。
- `newtype` 声明称为 **Newtype**。
- `type X = { ... }` 定义的记录称为 **Struct**。
- `type X = A | B` 用 `|` 分隔备选类型，称为 **Union**。

按类型别名右侧的实际形状区分 Struct 与 Union，避免将泛指别名的 `type` 一律称作 Struct。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 手册、系统提示词与独立 Skill 对四类声明或类型形状采用同一套术语，并区分文档称呼与源码关键字。
- [x] #2 改动限于上述文档，不引入 `struct`、`union` 等新关键字，不改 `.sc` 文件、文法、编译器或运行时。
- [x] #3 文档与 Skill 中的现有示例含义保持不变，通过 guides、docs-drift 和独立 Skill 校验。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 核对手册、系统提示词与导出 Skill 的术语，保留已有语法示例和历史决定。
2. 在读者入口给出 ADT、Newtype、Struct 和 Union 映射，统一相关说明。
3. 检查文档差异、guides、docs-drift、skill 和全量验证。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
在 4957bde 上核对 8 份面向用户和 Agent 的文档。34 个 sc 代码块逐字不变。隔离检出执行 pnpm run build:packages、guides / docs-drift / skill（25 项）、pnpm run verify（103 个文件，1,063 项）和 node scripts/check-generated.mjs 全部通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
手册、术语表、系统提示词和导出 Skill 统一使用 ADT、Newtype、Struct、Union。说明 type 也能命名普通别名和数组，未调整语法、模型或生成器。
<!-- SECTION:FINAL_SUMMARY:END -->
