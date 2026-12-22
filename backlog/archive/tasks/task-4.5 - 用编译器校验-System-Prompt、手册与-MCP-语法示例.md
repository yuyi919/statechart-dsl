---
id: TASK-4.5
title: 用编译器校验 System Prompt、手册与 MCP 语法示例
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T03:07:38Z'
updated_date: '2026-12-22T04:22:16Z'
labels:
  - docs
  - langium-ai
dependencies: []
references:
  - packages/statechart-compiler/prompts/statechart-system-prompt.md
  - docs/dsl-syntax.md
parent_task_id: TASK-4
priority: high
ordinal: 23000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Prompt 嵌套状态示例的 initial child 后有非法分号。对照 validator 澄清纯规则机器、普通机器、复合状态和 region 的 initial 条件。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 完整示例和补齐上下文的片段通过真实解析及校验，分号和漏写必要 initial 的反例失败
- [x] #2 手册、Prompt 与 MCP 两种指南的规则一致，区分建议写法和语法硬约束，离线测试防止漂移
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
以 ADR 0004 为准，验证事实导出和物化路径反例、双端默认值、实际任务图与指南，再运行工作区 verify。TASK-4.5 本阶段仅同步兜底与相关示例。

提取两种 MCP 实际文本并比对源文件，逐块补齐上下文验证，覆盖 initial 边界与分号反例。

复查制品中 full-manual 错返 Prompt 的问题；隔离 stdio 对比两种指南原文，分别移除资源并断言显式错误；验证 pack、watch、verify 和生成漂移。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
阶段 1C 已同步四策略兜底、initial、事件及保留名称，移除非法分号。实测手册完整示例、补齐的 Prompt sum 和嵌套状态通过，分号与缺 initial 两例各报 1 错。其余片段和 MCP 双指南持续一致性测试留阶段 2。

两种 MCP 指南与源文件逐字比对。手册五段、Prompt 六段组成的程序及边界反例，guides.test.ts 8/8。

制品回归 cbda47f：隔离 stdio 新断言先复现 full-manual 错返 Prompt，修复后两种格式与各自原文逐字一致，分别移走文件仅对应请求返回 isError。Linux verify 14/14（107 项测试），watch:workspace 修改与还原手册均重建并逐字匹配，生成漂移检查通过。本轮 Windows 待 CI。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
区分示意模板和可编译代码，修正绑定与 initial 说明，验证缺失 initial 与分号会报错。

编译器 pack 监听并输出手册，MCP 缺失资源时显式报错，双指南隔离验收通过。
<!-- SECTION:FINAL_SUMMARY:END -->
