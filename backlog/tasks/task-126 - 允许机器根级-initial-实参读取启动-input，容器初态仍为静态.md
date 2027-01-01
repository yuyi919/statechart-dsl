---
id: TASK-126
title: 允许机器根级 initial 实参读取启动 input，容器初态仍为静态
status: To Do
assignee: []
created_date: '2027-01-01T13:38:49Z'
updated_date: '2027-01-01T19:12:58Z'
labels:
  - compiler
  - xstate
  - language
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/11
priority: medium
type: feature
ordinal: 127000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
维护者已确认后续方向。在每台机器的根 initial 支持 initial State(input.x)，与 XState v6 顶级机启动及子机收到各自启动 input 的语义对齐。复合态和并行区域 initial 继续禁止读取 input，不让启动作用域泄漏到重入路径。现行静态契约见 docs/DSL-SYNTAX.md。TASK-125 不改变此行为。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 仅在机器根 initial 中对启动 input 做名称与类型检查。容器初态、ctx 和 event 仍受现行限制。
- [ ] #2 同一机器多个 Actor 分别使用自己的启动输入。覆盖顶级机和子机启动、复合重入及缺失或非法输入。
- [ ] #3 实施前记录 ADR，验证 AOT、Live、编辑器与文档，明确各端子机支持范围。
<!-- AC:END -->
