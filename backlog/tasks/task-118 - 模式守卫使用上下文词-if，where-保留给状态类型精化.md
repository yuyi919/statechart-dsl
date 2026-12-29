---
id: TASK-118
title: 模式守卫使用上下文词 if，where 保留给状态类型精化
status: Done
assignee:
  - '@codex'
created_date: '2026-12-29T04:18:47Z'
updated_date: '2026-12-29T07:58:19Z'
labels:
  - dsl
  - language
dependencies: []
documentation:
  - docs/adr/0024-pattern-if.md
priority: low
type: feature
ordinal: 120000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
采用 MoonBit 风格的模式守卫，迁移 is、事件及调用结果 match、choice。保留状态类型精化 where 和 whereClause AST 字段。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 确认 if 可在标识符与无分隔符声明中继续使用，重点覆盖事实名 if 紧随 is 模式、嵌套守卫、布尔优先级、注释和错误恢复。检查所有样例的 AST、绑定与语义等价。
- [x] #2 评估一次迁移与兼容期的取舍及旧写法定位诊断，不得误改状态类型精化、字符串或注释。核对 LSP、TextMate、Mermaid、手册、提示词、Skill、样例及测试夹具的同步范围。
- [x] #3 形成简短决策与迁移清单。若后续采纳，实施前按语言演进流程补 ADR，验证 CLI、零 eval、Pure / Effect 与规则轨迹不变。
- [x] #4 实施一次迁移，旧 where 只用于精确报错，增加安全 Quick Fix。全仓验证后合入 master。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 基于 4dadc2b 保存 44 份 AST、863 处引用与诊断和规则边界轨迹，先落 ADR 0024。
2. 改文法与局部诊断，复验无分隔符槽位、保留字、作用域、工具链与恢复态。按 CST 迁移存量模型，新增最小正例。
3. 同步文档、提示词、Skill 和编译器测试。重比 AST、CLI、浏览器和两个生成目标的证据，跑构建、verify、产物校验与扩展。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
TASK-112 工作树内存实验（未改仓内文法）：只将两个匹配守卫关键字改成 if，并纳入 ActionName 上下文词。按 CST 替换 12 份示例中 41 处，其中 is 26、match 7、choice 8，保留 4 处状态精化。43/43 份源码重解析 AST 等价，Langium 运行期原有的 and / or 备选路径告警数两版均为 4。if 作事件、参数、表、事实名及 is number 后紧邻 if = true（含注释）均可解析。仍需另验局部恢复、诊断和迁移体验，本轮不改变关键字。

基线 4dadc2b，先提交 ADR 0024。对 44 份原模型用 CST 定位 41 处模式守卫（26 个 is、7 个 match、8 个 choice），只改关键字，保留 4 处状态 where。扣除词长差后，Langium AST、863 个引用目标、2 条既有诊断全部相同。Web 的 emotion-intake-engine 和 risk-order-flow 生成物仅源偏移量变化。
更新存量示例：examples/models/basics/{emotion-intake,risk-order}、features/{full-syntax-tour,stock-reservation}、patrol-bot/patrol-bot、werewolf-configurable/table、werewolf/{day-phase,death-resolution,night-phase,speech-phase} 和 skills/stateclause/examples/{offer-desk,route-result}。无需修改 examples/packages 的调用。新增 examples/models/features/pattern-if.sc，结合票号筛选和入态精化。
按模块执行 statechart-cli validate --json，12 个目录 45 份全通过，保留 closed 不可达和 triage.peak 空命中默认 0 两条既有警告。旧票据模型在 check、validate、eval、generate 均被拒绝，定位 7:37 和 14:25，未写产物。无分隔符 fact、名称 if 和未完成 if 的局部恢复已覆盖。
在隔离目录执行 emit-pkg --effect、tsc --strict 和 node --disallow-code-generation-from-strings，实际 Pure 与 Effect Actor 对 None、空串、1/8/9 位票号一致。EmotionIntakeEngine 的 severity 69/70、84/85 在 CLI、浏览器、Pure、Effect 和 ./rules 的值、事实、绑定、matchedArms、ruleId 等价，迁移前后完整报告逐字节相同。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
按 ADR 0024 完成语法、精确迁移诊断和单词 Quick Fix，保留状态 where、AST whereClause 与 IR where。存量与新增示例、验证命令和对照证据列于实施记录。实现 de34eef。pnpm run build:packages、14 文件 189 个专项测试、pnpm run verify（127 文件 1403 项、34/34）、node scripts/check-generated.mjs 与 pnpm run check:pack 均通过。xvfb-run -a pnpm run vsix:dev 在真实 VS Code 开发、安装及窗口重载后均通过，实测旧守卫精确改为 if，保存前磁盘不变。未发布。
<!-- SECTION:FINAL_SUMMARY:END -->
