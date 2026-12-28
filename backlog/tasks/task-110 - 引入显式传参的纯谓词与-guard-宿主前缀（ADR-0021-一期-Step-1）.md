---
id: TASK-110
title: 引入显式传参的纯谓词与 guard 宿主前缀（ADR 0021 一期 Step 1）
status: Done
assignee:
  - '@codex'
created_date: '2026-12-28T07:48:17Z'
updated_date: '2026-12-28T08:20:57Z'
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
- [x] #1 机内非空带类型参数、纯调用解析、严格布尔、无环和无捕获校验通过，旧宿主调用有定位诊断，支持 [guard guard(true)]。
- [x] #2 Pure、Effect、CLI 与浏览器规则求值验证按值顺序、短路与 facts 时机，局部类型证明和证据不外泄。
- [x] #3 LSP 语义高亮、悬停、定义、引用、重命名、补全及 outline 独立 predicates 与 TextMate、手册、提示词和 Skill 同步。
- [x] #4 迁移宿主守卫及 Table 的布尔判断，保留 verdict、canProbe、mayRetry，提取巡检读数范围判断，示例回放通过。
- [x] #5 Step 1 独立通过 build:packages、verify、check-generated 与 check:pack。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 以 71ad127 和 #6 为基线，锁定 ADR 0021，复核原守卫调用与证据消费者。
2. 先写迁移、顺序与失败用例，生成文法并接通调用解析、类型与 DAG，补 IR、零 eval、Pure/Effect。
3. 迁移模型与夹具，覆盖 LSP、outline、文档及双入口 Actor，核对输出契约和包。
4. 按任务 AC 跑四项全量验收并记录独立提交边界。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
71ad127 基线的 41 个模型中，7 个文件的 22 次宿主调用逐个核对 AST，显式加 guard 后名称与实参一致。Table 从 11 个布尔表及 verdict 收到 9 个 predicate 及 verdict，PatrolBot 三处共用 inRange，保留 canProbe 和 OrderFlow.mayRetry。full-syntax-tour 加混合守卫示范，维持语法覆盖。

验收通过。pnpm run build:packages 7/7，pnpm run verify 34/34（121 个文件，1285 项），node scripts/check-generated.mjs，pnpm run check:pack（246491 字节、154 文件，隔离安装通过）。另跑 example:werewolf-configurable、example:patrol 及 VS Code 1.151.1 开发态和安装 VSIX 的真实编辑器冒烟，覆盖语义着色、悬停、跳转、重命名。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
一期 Step 1 完成。纯谓词在两种 v6 入口与零 eval 规则求值可用，按值求参、不导出证明，显式 guard 消除宿主歧义。同步语言工具、示例与写作指南。静态内建留给 TASK-111。
<!-- SECTION:FINAL_SUMMARY:END -->
