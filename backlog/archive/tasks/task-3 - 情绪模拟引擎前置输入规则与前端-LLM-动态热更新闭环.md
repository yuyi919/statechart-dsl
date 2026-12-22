---
id: TASK-3
title: 情绪模拟引擎前置输入规则与前端 LLM 动态热更新闭环
status: Done
assignee: []
created_date: '2026-12-21T07:22:54Z'
updated_date: '2026-12-22T03:53:35Z'
labels:
  - rule-engine
  - emotion-intake
  - llm-hot-reload
dependencies: []
references:
  - packages/statechart-compiler/src/language/statechart.langium
  - packages/reasoner/README.md
  - apps/web/src/main.ts
priority: high
ordinal: 3000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
面向情绪模拟引擎的前置输入评估层，在现有 Langium 4.5 编译器与 Playground 基础上，扩展 Statechart DSL 规则引擎（facts 派生事实、多命中策略、自动 Trace），提供纯浏览器零 eval 运行时入口，并在 apps/web 实现由前端 LLM 动态输入并热更新规则的闭环演示（预留与 @starter/reasoner 符号推理层的桥接点）。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 编译器内核支持 facts 派生事实、ruleset 多命中策略（first/collect/sum/max）与自动决策 Trace
- [x] #2 提供零 node:fs、零 eval 的 @starter/statechart-compiler/browser 运行时，支持实时校验、热替换与快照回滚
- [x] #3 apps/web 提供情绪前置规则演示面板，支持前端编辑/LLM 改写 .sc、诊断自动回传修复及命中规则 Trace 高亮
- [x] #4 工作区 pnpm run verify 全部通过且不破坏现有跨包边界与 Mermaid 渲染测试
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Subtasks TASK-3.1, TASK-3.2, and TASK-3.3 implemented and verified with Langium 4.5 generate, tsc --strict, and Node E2E tests. Run pnpm run verify on local Node 26 to check off AC #4 and mark TASK-3 Done.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Linux Node 26.15.0 / pnpm 12.29.0 冻结安装后完整 verify 14/14，70 项测试含边界检查通过。Chromium 真实渲染 Mermaid SVG，情绪面板拒绝错误事件字段更新，导出异常可见。此次未调用在线模型。
<!-- SECTION:FINAL_SUMMARY:END -->
