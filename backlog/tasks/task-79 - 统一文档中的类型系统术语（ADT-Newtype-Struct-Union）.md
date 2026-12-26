---
id: TASK-79
title: 统一文档中的类型系统术语（ADT / Newtype / Struct / Union）
status: To Do
assignee: []
created_date: '2026-12-26T06:57:10Z'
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
- [ ] #1 手册、系统提示词与独立 Skill 对四类声明或类型形状采用同一套术语，并区分文档称呼与源码关键字。
- [ ] #2 改动限于上述文档，不引入 `struct`、`union` 等新关键字，不改 `.sc` 文件、文法、编译器或运行时。
- [ ] #3 文档与 Skill 中的现有示例含义保持不变，通过 guides、docs-drift 和独立 Skill 校验。
<!-- AC:END -->
