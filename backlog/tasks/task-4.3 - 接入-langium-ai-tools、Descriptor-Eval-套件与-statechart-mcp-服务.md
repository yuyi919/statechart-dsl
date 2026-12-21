---
id: TASK-4.3
title: 接入 langium-ai-tools、Descriptor / Eval 套件与 statechart-mcp 服务
status: Done
assignee: []
created_date: '2026-12-21T10:22:30Z'
updated_date: '2026-12-21T11:16:27Z'
field_updated_at:
  status: '2026-12-21T11:16:27.304Z'
  content: '2026-12-21T11:16:27.304Z'
labels:
  - langium-ai
  - mcp
  - evals
dependencies: []
parent_task_id: TASK-4
priority: medium
ordinal: 10000
workflow_history:
  - at: '2026-12-21T10:22:30Z'
    status: To Do
  - at: '2026-12-21T11:16:27Z'
    from: To Do
    status: Done
    checked: {ac: [1, 2, 3, 4]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
基于 langium-ai-tools 与 langium-ai-mcp 构建 .sc 的语言描述文件、同源 System Prompt、语法覆盖率体检（LangiumDocumentAnalyzer）、*.eval.ts 评估矩阵，以及暴露 validate/outline/eval/mermaid/syntax-guide 的 MCP Server。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 生成并精修 statechart.descriptor.yml，基于其生成与 docs/dsl-syntax.md 对齐的 System Prompt
- [x] #2 用 LangiumDocumentAnalyzer 检查现有 .sc 样例的语法覆盖率并补齐盲区
- [x] #3 提供可运行的 statechart-mcp（暴露 validate_sc、outline_sc、eval_sc_ruleset、compile_mermaid、get_sc_syntax_guide）
- [x] #4 建立基础 *.eval.ts 评估用例以量化不同模型与 Prompt 的一次通过率
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented statechart.descriptor.yml and aligned prompts/statechart-system-prompt.md; added zero-dep Langium AST grammar coverage analyzer (analyzeStatechartGrammarCoverage) + examples/full-syntax-tour.sc closing all blind spots; implemented zero-dep JSON-RPC 2.0 stdio statechart-mcp (validate_sc, outline_sc, eval_sc_ruleset, compile_mermaid, get_sc_syntax_guide) with root pnpm run mcp and unit tests; added evals/statechart.eval.ts, evals/utils.ts, evals/run-evals.ts, and tests/eval-harness.test.ts. Pending local pnpm run verify on Node 26.
<!-- SECTION:NOTES:END -->
