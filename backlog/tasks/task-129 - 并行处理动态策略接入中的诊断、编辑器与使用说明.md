---
id: TASK-129
title: 并行处理动态策略接入中的诊断、编辑器与使用说明
status: To Do
assignee: []
created_date: '2027-01-01T19:13:25Z'
labels:
  - dx
  - parallel
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/10
  - https://github.com/yuyi919/stateclause/issues/11
documentation:
  - docs/MCP.md
  - docs/LIVE-MACHINE.md
priority: medium
type: task
ordinal: 130000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
把可单独合入的小项放在同一组，按子项分别领取。解析提示、编辑器、能力说明、独立分发、资源清理各有独立写入范围。已有 guard 比较提示与 MCP 共同字段按现有契约回归，不重复立项。CLI 漂移检查、协议和运行时能力单独跟踪。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 各子项都有独立的验证证据，可单独交付或回退。
- [ ] #2 汇合后核对示例与用户手册中的命令和诊断，保持既有合法语法、工具错误分类与宿主接口兼容。
<!-- AC:END -->
