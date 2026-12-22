---
id: TASK-38
title: 修复 v6 生成代码对原始字符串 length 的读取
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-22T09:32:01Z'
labels:
  - xstate-v6
dependencies: []
priority: high
type: bug
ordinal: 54000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
交叉审查在 508bed8 发现 string.length 静态合法，但生成的 $field 在规则和调用入参读取原始字符串长度时返回 undefined。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 实际运行生成的规则及调用，覆盖 ctx 和 event 字符串长度、空值和必填参数
- [ ] #2 仅对原始字符串放行 length，其他属性和缺失值维持原有边界
- [ ] #3 全仓验证和生成漂移检查通过
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
先跑能失败的 v6 生成代码测试，核对各场景作用域，再收窄修复共享读取函数并独立复审。验证推送后合并 master。
<!-- SECTION:PLAN:END -->
