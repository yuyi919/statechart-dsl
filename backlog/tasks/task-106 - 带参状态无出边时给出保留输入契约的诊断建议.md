---
id: TASK-106
title: 带参状态无出边时给出保留输入契约的诊断建议
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T15:07:23Z'
updated_date: '2026-12-27T15:12:58Z'
labels:
  - compiler
  - lsp
dependencies: []
references:
  - TASK-105
  - packages/statechart-compiler/src/language/statechart-validator.ts
priority: medium
type: bug
ordinal: 108000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
离线盲测中的 Accepted(battery: number) 收到 dead-end-state。照提示改 final 后，保留参数无法解析，去掉参数又破坏入边传值。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 带参叶状态解释 final 不能接收输入，提示按业务需要保留等待或添加出边，不建议直接改写为 final。
- [x] #2 保留 warning、dead-end-state 和名称范围，普通无参状态仍有原提示。用实际盲测模型与回归测试验证。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 用带入参和无入参两种模型对照，先复现旧诊断的不可用建议。
2. 只按状态参数选择建议，保留原校验条件、诊断码、定位和级别，同步状态输入说明。
3. 构建后用共享充电柜首稿复核 CLI、浏览器和生成物，检查编辑器发布说明。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
82eba2f 的定向测试在带参用例失败，修正后 6 文件 66 项专项测试通过。共享充电柜首稿在真实打包 CLI、浏览器 API 和 stdio LSP 中均只报 dead-end-state，仍为 Warning，定位第 42 行第 9 至 17 列（结束列不含）。与旧版对比只有诊断建议变化，生成的 TS、Mermaid 逐字节一致。pnpm run verify 通过 34/34，118 个文件、1236 个测试。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
按有无状态参数区分无出边建议，保留输入契约和原诊断级别。同步手册、Skill 中的收窄传参示例及编译器和扩展的 Changeset。
<!-- SECTION:FINAL_SUMMARY:END -->
