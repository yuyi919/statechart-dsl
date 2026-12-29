---
id: TASK-112
title: 显式声明并验证 facts 和 ruleset 事件输入域（ADR 0022）
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-28T07:48:47Z'
updated_date: '2026-12-29T03:37:25Z'
labels:
  - dsl
  - language
dependencies:
  - TASK-111
references:
  - https://github.com/yuyi919/stateclause/issues/6
  - https://github.com/yuyi919/stateclause/issues/9
documentation:
  - docs/adr/0021-pure-predicates.md
  - docs/adr/0022-rule-event-domains.md
  - docs/discussions/2026-12-28-rule-event-domains.md
priority: medium
type: feature
ordinal: 114000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
以固定 event: A | B 槽位区分业务事件与普通类型。机内显式传 event，机外先分派再计算，移除规则对运行时标签的依赖。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 ADR 0022 Accepted，收口 #9 并记录可选域与直接模式臂的后续边界。
- [ ] #2 本机公开、内部事件与普通类型分域解析，校验多块事实、显式调用、联合及全路由包含。生命周期仅用无事件表或纯谓词，保留原有专用载荷访问。
- [ ] #3 CLI、浏览器与 Pure / Effect 一致。严格单表返回值或轨迹，输入错误抛 RuleInputError，报告入口显式区分错误与跳过。按域分派后验证载荷，一次读取、预计算与分表投影，隔离私有事件。
- [ ] #4 迁移旧表和调用，同步 outline、LSP、TextMate、手册、描述符、提示词及 Skill，新增可运行示例。
- [ ] #5 核对真实 Actor、严格类型、短路与证据。运行 build:packages、verify、check-generated 和隔离打包验收。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 对照评审做文法与模式反例验证，锁定 ADR 0022。
2. 落地声明、调用、域分析及 IR，迁移示例和夹具。
3. 对齐零 eval 与生成接口、外部报告、Web 和编辑器。
4. 回归验证，更新指南和交付证据。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
采纳 #9 两篇评审的显式传值、全触发校验和单读投影，定稿 863e02a，已在 https://github.com/yuyi919/stateclause/issues/9#issuecomment-8173178533 回复并关闭 RFC。内存重解析 42 份旧输入 AST 一致，Some(event) 为普通调用，Option.None 实测命中放行兜底，后续边界见 TASK-117。
<!-- SECTION:NOTES:END -->
