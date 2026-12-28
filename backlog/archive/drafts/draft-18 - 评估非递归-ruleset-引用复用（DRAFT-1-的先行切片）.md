---
id: DRAFT-18
title: 评估非递归 ruleset 引用复用（DRAFT-1 的先行切片）
status: Draft
assignee: []
created_date: '2026-12-26T06:57:48Z'
updated_date: '2026-12-28T11:31:58Z'
labels:
  - dsl
  - rule-engine
  - reuse
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
作为 DRAFT-1 的低风险先行切片，评估多个规则集需要同一判断时，能否在原命名空间内按名称引用另一个 `ruleset` 的求值结果。复用范围限于规则集之间，不引入新命名空间、参数化或规则覆盖。先于 DRAFT-1 的 `extends` / `prepend` / `append` 策略叠加进行评估。

- 沿用 `facts` 的依赖图和无环校验思路。允许无环依赖，拒绝直接自引及跨多个规则集的间接递归，诊断应能指出引用环。
- 保持 `ruleId`、`matchedArms` 及推理事实 `rule_contribution` 的原有语义。被引用规则的命中仍归原规则集，不因复用重编号、摊平到调用方或重复记账。
- 待裁定引用写法、返回类型检查、同一轮重复引用是否共享求值，以及如何追溯被引用规则的证据。对照单独求值，核对空命中、多次引用与短路未执行路径。
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
### TASK-81 实测 · 规则集之间没有重复判断

[PatrolBot](../../../examples/models/patrol-bot/patrol-bot.sc) 用 `facts.visitedA`、`facts.visitedB` 表达点位是否已有读数，`progress` 只计数。能量判断只写在 `canProbe`，由两个独立转移共用。两条规则集无需互相引用。三处读数范围检查在同一 `onDone` 的不同 `where` 中，依赖本臂绑定，见 DRAFT-19。应另找确有跨规则集复用的样本再评估证据归属与缓存。

### TASK-82 实测 · 同机可复用判断与跨机寻址

[主机](../../../examples/models/werewolf/werewolf-game.sc)的 `today` 和 `authorizedHunter` 都比较 `event.day == ctx.day`。独立副本提取 `facts.currentDay` 后 CLI、严格类型和双入口 10 组测试通过。该事实也会在不带 day 的发牌、内部推进等路径求值，交付版保留两个局部比较。[死亡结算](../../../examples/models/werewolf/death-resolution.sc)已在两个连续 choice 中复用 `remove`，分别处理初次出局和毒药，同人只死亡一次。

主要重复是按不同目标检查存活，分散在四台裁决机，各自的 `by`、`primary`、`poison` 和候选目标不同。同一命名空间内的无参规则引用无法消除这些展开。优先用 DRAFT-22 比对按键查询，再找确实需要跨规则引用及证据归属的案例。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
[ADR 0021](../../../docs/adr/0021-pure-predicates.md) 已取代本提议。禁止规则表嵌套调用。纯布尔判断通过显式传参的 `predicate` 复用，独立决策表保留自己的归因。带参规则表由 TASK-114 处理，策略叠加仍见 DRAFT-1。
<!-- SECTION:FINAL_SUMMARY:END -->
