---
id: TASK-112
title: 引入 event.VOTE 本机事件类型与显式求值输入域（ADR 0021 二期）
status: To Do
assignee: []
created_date: '2026-12-28T07:48:47Z'
updated_date: '2026-12-28T12:33:01Z'
labels:
  - dsl
  - language
dependencies:
  - TASK-111
references:
  - https://github.com/yuyi919/stateclause/issues/6
  - https://github.com/yuyi919/stateclause/issues/9
documentation:
  - docs/adr/0021-pure-predicates.md
  - docs/adr/0022-rule-event-domains.md
  - docs/discussions/2026-12-28-rule-event-domains.md
priority: medium
type: feature
ordinal: 114000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
显式约束可接受的事件和机外规则输入，避免靠事件字段反推或暗中注入当前事件。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 短 ADR 明确 event 名字空间、事件联合、显式传参与同名普通类型隔离，覆盖多事件与生命周期。
- [ ] #2 规则输入域反映在 CLI、浏览器、公开声明和双目标的正反例中，不绕过可选字段或必填校验。
- [ ] #3 同步 LSP、示例、迁移诊断、提示词和 Skill，验证现有证据与调用顺序。
<!-- AC:END -->
