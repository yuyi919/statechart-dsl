---
id: TASK-118
title: 评估以上下文词 if 表示模式守卫，where 保留给类型精化
status: To Do
assignee: []
created_date: '2026-12-29T04:18:47Z'
updated_date: '2026-12-29T04:19:00Z'
labels:
  - dsl
  - language
dependencies: []
priority: low
type: feature
ordinal: 120000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
独立评估 MoonBit 风格的模式守卫。只替换 RuleCompareOrMatch 与 ArmCondition 的 where，保留 state S where { … } 和 whereClause AST 字段。与 TASK-112 和可选事件域解耦。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 确认 if 可在标识符与无分隔符声明中继续使用，重点覆盖事实名 if 紧随 is 模式、嵌套守卫、布尔优先级、注释和错误恢复。检查所有样例的 AST、绑定与语义等价。
- [ ] #2 评估一次迁移与兼容期的取舍及旧写法定位诊断，不得误改状态类型精化、字符串或注释。核对 LSP、TextMate、Mermaid、手册、提示词、Skill、样例及测试夹具的同步范围。
- [ ] #3 形成简短决策与迁移清单。若后续采纳，实施前按语言演进流程补 ADR，验证 CLI、零 eval、Pure / Effect 与规则轨迹不变。
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
TASK-112 工作树内存实验（未改仓内文法）：只将两个匹配守卫关键字改成 if，并纳入 ActionName 上下文词。按 CST 替换 12 份示例中 41 处，其中 is 26、match 7、choice 8，保留 4 处状态精化。43/43 份源码重解析 AST 等价，Langium 运行期原有的 and / or 备选路径告警数两版均为 4。if 作事件、参数、表、事实名及 is number 后紧邻 if = true（含注释）均可解析。仍需另验局部恢复、诊断和迁移体验，本轮不改变关键字。
<!-- SECTION:NOTES:END -->
