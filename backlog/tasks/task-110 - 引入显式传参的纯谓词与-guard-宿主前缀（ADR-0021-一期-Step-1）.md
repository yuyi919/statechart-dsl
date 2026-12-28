---
id: TASK-110
title: 引入显式传参的纯谓词与 guard 宿主前缀（ADR 0021 一期 Step 1）
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-28T07:48:17Z'
updated_date: '2026-12-28T07:48:51Z'
labels:
  - dsl
  - language
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/6
documentation:
  - docs/adr/0021-pure-predicates.md
priority: high
type: feature
ordinal: 112000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
用显式依赖的具名布尔判断替代没有证据消费者的两臂表。禁止隐式读取与裸内联，保留规则轨迹与宿主覆盖权。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 机内非空带类型参数、纯调用解析、严格布尔、无环和无捕获校验通过，旧宿主调用有定位诊断，支持 [guard guard(true)]。
- [ ] #2 Pure、Effect、CLI 与浏览器规则求值验证按值顺序、短路与 facts 时机，局部类型证明和证据不外泄。
- [ ] #3 LSP 语义高亮、悬停、定义、引用、重命名、补全及 outline 独立 predicates 与 TextMate、手册、提示词和 Skill 同步。
- [ ] #4 迁移宿主守卫及 Table 的布尔判断，保留 verdict、canProbe、mayRetry，提取巡检读数范围判断，示例回放通过。
- [ ] #5 Step 1 独立通过 build:packages、verify、check-generated 与 check:pack。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 以 71ad127 和 #6 为基线，锁定 ADR 0021，复核原守卫调用与证据消费者。
2. 先写迁移、顺序与失败用例，生成文法并接通调用解析、类型与 DAG，补 IR、零 eval、Pure/Effect。
3. 迁移模型与夹具，覆盖 LSP、outline、文档及双入口 Actor，核对输出契约和包。
4. 按任务 AC 跑四项全量验收并记录独立提交边界。
<!-- SECTION:PLAN:END -->
