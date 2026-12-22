---
id: TASK-3.2
title: 提供纯浏览器零 eval 规则运行时 (@starter/statechart-compiler/browser)
status: Done
assignee: []
created_date: '2026-12-21T07:22:55Z'
updated_date: '2026-12-21T08:21:54Z'
labels:
  - runtime
  - browser
  - security
dependencies:
  - TASK-3.1
references:
  - packages/statechart-compiler/package.json
  - packages/statechart-compiler/vite.config.ts
parent_task_id: TASK-3
priority: high
ordinal: 5000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
从 @starter/statechart-compiler 拆分纯浏览器安全子入口（基于 Langium EmptyFileSystem，零 node:fs 依赖），实现 loadLiveRules(source)：实时 Parse + Validate、零 eval 白名单 AST 求值器（带最大步数上限防死循环）、自动 Explainable Trace，以及不可变 RuleBundle 原子热替换与回滚。同时在求值结果与 Trace 中对齐 @starter/reasoner FactBase 契约（稳定 ruleId、归一化标签与标量结果，并提供零跨包耦合的 toReasonerFacts 映射助手）。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 packages/statechart-compiler 导出 ./browser 入口，不引入任何 Node 内置模块且通过 tests/workspace.test.ts 边界校验
- [x] #2 loadLiveRules(source) 在浏览器环境下返回结构化诊断或不可变 RuleBundle，求值过程完全不使用 eval/new Function
- [x] #3 支持原子热替换与回滚到上一有效版本，并附带单测覆盖正常求值、诊断拦截、步数超限保护与 Trace 输出
- [x] #4 求值 Trace 与输出结构包含稳定 ruleId 与可映射至 @starter/reasoner FactBase 的标准化数据（不直接依赖 @starter/reasoner）
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Added browser-safe zero-eval rule runtime (src/runtime/live-rules.ts) and ./browser public export (src/browser.ts) with Langium EmptyFileSystem validation, whitelist AST evaluator, RuleStepLimitError budget guard, immutable RuleBundle atomic hot-swap/rollback store, and zero-coupling toReasonerFacts mapper.
<!-- SECTION:NOTES:END -->
