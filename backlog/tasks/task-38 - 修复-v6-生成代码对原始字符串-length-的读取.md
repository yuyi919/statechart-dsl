---
id: TASK-38
title: 修复 v6 生成代码对原始字符串 length 的读取
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T09:32:01Z'
updated_date: '2026-12-22T09:35:47Z'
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
- [x] #1 实际运行生成的规则及调用，覆盖 ctx 和 event 字符串长度、空值和必填参数
- [x] #2 仅对原始字符串放行 length，其他属性和缺失值维持原有边界
- [x] #3 全仓验证和生成漂移检查通过
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
先跑能失败的 v6 生成代码测试，核对各场景作用域，再收窄修复共享读取函数并独立复审。验证推送后合并 master。
<!-- SECTION:PLAN:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
先复现 v6 规则和 Actor 失败，再用相同输入确认 v5 和浏览器也漏读原始字符串长度。三个读取函数只放行字符串 length。独立复审覆盖空串、UTF-16、缺失必填和原型属性，以及本机 entry、exit、invoke 与子机上下文入参。四份受影响的 Web 单机输出由 CLI 重建。pnpm run verify 全部 14 项、350 个测试、check-generated 和隔离安装的 smoke-emit-pkg 均通过。
<!-- SECTION:FINAL_SUMMARY:END -->
