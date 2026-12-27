---
id: TASK-103
title: 深化上下文补全中的深层字段、无前缀分支与事件候选
status: To Do
assignee: []
created_date: '2026-12-27T06:50:56Z'
labels:
  - lsp
  - vscode
  - langium
dependencies: []
references:
  - TASK-88
  - packages/statechart-compiler/src/language/statechart-completion.ts
  - packages/statechart-compiler/tests/completion.test.ts
documentation:
  - docs/VSCODE.md
  - .agents/skills/langium-dsl-engineering/SKILL.md
priority: medium
type: enhancement
ordinal: 105000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-88 后续建议顺序第 2 项。当前已有路径根的首层成员及显式类型前缀的变体候选。沿已有接收者类型与局部作用域补全，复用符号解析，不扩展 .sc 文法或类型规则。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 覆盖 ctx、event、input、facts 的深层路径，按接收者类型和同目录别名给出可达成员。未知或不完整路径不猜测，替换中间段不吞前后点号。
- [ ] #2 在未写类型前缀的 match 分支按被匹配类型提供合法变体，区分同名声明。补全落地可重新解析，已支持的限定名候选保留。
- [ ] #3 验证多事件共有字段与已证明收窄后的专用字段，证明不跨分支泄漏。区分 raise / emit 事件与同名无参动作，候选和插入文本对应正确命名空间。
- [ ] #4 用 langium/test 覆盖光标位置、编辑范围、去重及恢复态，在 VS Code 复验未保存的同目录变更，更新补全说明。
<!-- AC:END -->
