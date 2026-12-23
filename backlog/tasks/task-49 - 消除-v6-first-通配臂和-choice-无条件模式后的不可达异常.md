---
id: TASK-49
title: 消除 v6 first 通配臂和 choice 无条件模式后的不可达异常
status: Done
assignee:
  - '@codex'
created_date: '2026-12-23T03:05:52Z'
updated_date: '2026-12-23T03:07:37Z'
labels: []
dependencies: []
ordinal: 65000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
复核 aee3220 遗留生成代码，保留有条件和未穷尽路径。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 验证无条件返回后不产生多余异常，条件失败仍有回退。
- [x] #2 重生成并验证 Web 示例。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
核对 IR 和语法，回归测试先复现，修正生成器并检查产物。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
修复前 decide 生成断言失败。修复后编译器相关 30 项、Web 25 项、构建、vp check、生产 smoke 通过。顶层 binding 仅在 IR 测试覆盖，未扩展 DSL。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
first 识别无条件臂，choice 和 is 共享通配及绑定判断，where 保留回退。生成物删除 8 个多余 throw 并刷新摘要。
<!-- SECTION:FINAL_SUMMARY:END -->
