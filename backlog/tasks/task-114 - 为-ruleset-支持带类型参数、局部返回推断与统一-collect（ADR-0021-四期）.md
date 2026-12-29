---
id: TASK-114
title: 为 ruleset 支持带类型参数、局部返回推断与统一 collect（ADR 0021 四期）
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-28T07:48:49Z'
updated_date: '2026-12-29T08:02:54Z'
labels:
  - dsl
  - language
dependencies:
  - TASK-113
references:
  - https://github.com/yuyi919/stateclause/issues/6
  - https://github.com/yuyi919/stateclause/issues/9
documentation:
  - docs/adr/0021-pure-predicates.md
  - docs/adr/0022-rule-event-domains.md
  - docs/adr/0025-ruleset-inputs-and-results.md
priority: medium
type: feature
ordinal: 116000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
减少规则表的重复声明与输入样板，统一 collect 的类型含义及机外批量求值协议，保留可归因决策表边界。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 短 ADR 明确形参、显式调用点、局部返回推断与 fails 的标注要求，未定或异构结果有可操作诊断。
- [ ] #2 统一 collect 元素与结果数组、空结果、批量输入及迁移协议，保留 ruleId、matchedArms 与 facts。
- [ ] #3 CLI、浏览器、双入口、LSP、手册、提示词和 Skill 联合验收，不引入隐式嵌套求值。
- [ ] #4 延续 ADR 0022，首槽 event: 仅用于本机事件契约，自由业务参数最多一个，多字段以具名类型或记录承载。允许只声明业务参数，禁止任意位置参数列表。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 复核 DRAFT-1/12、ADR 0004/0021/0022，冻结 b8990fa 上 45 份模型的 AST、870 个引用和诊断。用内存文法与现有消费者界定契约，先写 ADR 0025。
2. 补红例，实施声明、调用与局部结果推导，统一 collect，迁移存量示例和测试。让 IR 携带单一业务值，在机外校验输入并复用快照，同步 CLI、MCP、零 eval 与 Pure/Effect。
3. 更新编辑器、手册、提示词、Skill、描述符、示例与 Changeset，验证多事件、短路和作用域、强类型直接入口、批量跳过、证据、真实 Actor、严格 tsc、打包与 VS Code。跑全仓门禁并独立推送待复核。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
内存文法实证：普通 Param 与 EventDomain 在 event : ID | ID ) 上歧义，且会把 event: Option<A> 误收为业务类型。仅在业务参数名槽排除 event 后歧义消失，45 份模型解析无误，错误顺序、多参和重复事件被拒绝。基线 55 张规则表中 27 张有事件域，5 张有 fails，3 张 collect 的两种拼法需按实际整表数组结果收敛。
<!-- SECTION:NOTES:END -->
