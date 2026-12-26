---
id: DRAFT-18
title: 评估非递归 ruleset 引用复用（DRAFT-1 的先行切片）
status: Draft
assignee: []
created_date: '2026-12-26T06:57:48Z'
updated_date: '2026-12-26T06:58:19Z'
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
