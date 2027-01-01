---
id: TASK-129.1
title: 为误写空括号和 assign 提供定位诊断
status: To Do
assignee: []
created_date: '2027-01-01T19:13:26Z'
labels:
  - dx
  - parser
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/10
  - https://github.com/yuyi919/stateclause/issues/11
  - packages/statechart-compiler/src/language/statechart-document-validator.ts
  - TASK-104
parent_task_id: TASK-129
priority: medium
type: enhancement
ordinal: 131000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
负责解析诊断与用例。零参声明或调用的空括号、assign 漏逗号、嵌套左值和记录字面量会产生候选 token 长列表或误报右花括号。保留现有合法语法。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 无参宿主声明和 invoke 误加空括号时指向错误范围，给出可用写法和稳定诊断码。
- [ ] #2 assign 缺逗号、嵌套左值和未支持的记录字面量各有针对性提示。合法多字段赋值、构造器和现有 transition-guard-comparison 诊断无回退。
- [ ] #3 用 CLI 和浏览器的同一组正反例检查范围与诊断码，避免原始长候选列表遮蔽提示。
<!-- AC:END -->
