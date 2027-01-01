---
id: TASK-142
title: 在 LSP 中按工作区应用可选宿主契约
status: To Do
assignee: []
created_date: '2027-01-01T19:15:01Z'
labels:
  - lsp
  - host-contract
dependencies:
  - TASK-132
references:
  - https://github.com/yuyi919/stateclause/issues/11
  - packages/statechart-compiler/src/runtime/contracts/host.ts
  - packages/statechart-compiler/src/language/workspace
documentation:
  - docs/VSCODE.md
priority: medium
type: feature
ordinal: 148000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
下游希望在保存前发现策略签名和宿主约束漂移。编辑器要复用已有准入规则，避免维护另一套类型等价和错误解释。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 按工作区和文件选择纯数据契约，未启用时保留现有语言检查。配置不合法时能定位错误，不执行工作区提供的代码。
- [ ] #2 未保存编辑、契约变更、撤销和切换工作区后诊断及时更新或清除。不同工作区不串用配置。
- [ ] #3 相同源码和契约的 LSP 与进程内静态校验在错误码、类型等价与位置上相符，覆盖并发重建或取消。
<!-- AC:END -->
