---
id: TASK-65
title: 语法演进第二阶段 · 实现宿主守卫组合与布尔规则守卫
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-23T10:06:35Z'
updated_date: '2026-12-23T12:31:13Z'
labels:
  - dsl
  - syntax
  - routing
  - guards
dependencies: []
documentation:
  - docs/adr/0011-guarded-routing.md
  - docs/adr/0012-guard-composition.md
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
承接 DRAFT-10 的两项剩余设计与 Issue #4、#2，见 ADR 0012。方括号支持宿主守卫组成的布尔式，或独立引用带显式兜底的 first 布尔规则集。受保护的分支按原有顺序尝试。规则与宿主混用、凭静态穷尽省略兜底留待后续。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 四类守卫位置支持括号、not 与 !、and、or，优先级和左到右短路正确，保留单调用 IR、签名和参数作用域。
- [ ] #2 独立 ruleset 守卫仅支持带 _ 的 first 布尔规则。拒绝失败通道、其他策略、非布尔值、组合与缺兜底，正确隔离事件和绑定。
- [ ] #3 真实 Pure 和 Effect Actor 对照求值次数、未达分支、动作及结果，检查 v5 限制与 CLI、浏览器零 eval 的规则轨迹。
- [ ] #4 同步 LSP、TextMate、图示、手册、描述符、示例、系统提示词和独立 Skill，覆盖正反例与兼容性。
- [ ] #5 独立复审后通过 build:packages、专项、verify 及 check-generated，回读任务并推送当前分支。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 核对 ADR 0008、0011、0012、历史任务与守卫调用基线，先更新 ADR 0012。
2. 编写正反例，分工实现文法、IR、校验、生成和编辑器支持，再同步用户资产。
3. 用计数、抛错、事件边界和旧单守卫模型对比双入口。独立复审，跑全量和生成物检查后交付。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
TASK-64 承接调用成功结果分流及三类分支 where，见 ADR 0011。组合守卫与布尔规则守卫保留在本草稿，见 ADR 0012。候选设计独立裁定，不改变当前方括号语法。

TASK-64 期间用生成的 Pure Actor 验证现有替代方案。组合守卫第一项为 false 时第二项调用计数为 0，RETRY 留在 Pending。REVIEW 经布尔规则 needsReview 的事件 match 进入 Manual。

基线 d051a87 的 [first] 保持单个 GuardCall，and、!、ruleset 原均无法解析。ADR 0012 已 Accepted。四类守卫位置复用宿主调用参数，支持同义 not 与 !、分组及短路，或独立引用同机 first 布尔规则。保留裸调用 IR 和 v5 路径。DRAFT-13 记录明确留待后续的混用和穷尽省略兜底，并已回读。费用审批实跑 500 与 501 分流、锁定时短路，显式兜底的 pass 分别命中 #0/#1。

分 worktree 完成校验、生成及编辑器工作。独立复审反例已进入回归用例。保持公开事件与 facts 类型，平台事件仅在私有规则守卫中传入 type，比较时仅放宽比较操作数，涵盖记录与 Option 嵌套字面量。补强必缺字段、分组单调用与相邻转移作用域检查。组合中的宿主调用与规则守卫动态返回非布尔值时抛 TypeError。
<!-- SECTION:NOTES:END -->
