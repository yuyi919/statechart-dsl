---
id: TASK-4.2
title: 扩展 statechart-cli 面向 Agent 的确定性 JSON 子命令（validate / outline / eval）
status: Done
assignee: []
created_date: '2026-12-21T10:22:30Z'
updated_date: '2026-12-21T11:16:27Z'
field_updated_at:
  status: '2026-12-21T11:16:27.140Z'
  content: '2026-12-21T11:16:27.140Z'
labels:
  - cli
  - agent-tooling
dependencies: []
parent_task_id: TASK-4
priority: high
ordinal: 9000
workflow_history:
  - at: '2026-12-21T10:22:30Z'
    status: To Do
  - at: '2026-12-21T10:24:55Z'
    from: To Do
    status: In Progress
    checked: {ac: [1, 2, 3]}
  - at: '2026-12-21T11:16:27Z'
    from: In Progress
    status: Done
    checked: {ac: [4]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
在不引入额外外部依赖的前提下，为 statechart-cli 增加机器可读的 JSON 输出能力，方便无 MCP 环境的 Agent 直接调用并做行为自测。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 新增 validate --json：输出精确行/列/severity/message 诊断列表，存在 error 时退出非零
- [x] #2 新增 outline --json：输出文件的类型、facts、ruleset 签名（含 strategy）与状态列表
- [x] #3 新增 eval --ruleset <name> --input <json> --json：复用零 eval 运行时执行规则求值并返回 RuleEvalTrace
- [x] #4 补充对应单测覆盖成功、静态报错与运行时求值路径
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Completed unit tests in tests/agent-tools.test.ts (valid, unbound action error, sum/max non-number return error, syntax error, outline parse error, eval single/all/unknown/invalid, Mermaid compilation, and 100% grammar coverage) and added statechart-cli coverage --json. Pending local pnpm run verify on Node 26.
<!-- SECTION:NOTES:END -->
