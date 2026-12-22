---
id: TASK-18
title: 修正 CLI 输入、状态分类与诊断机器名，校准首次使用文档
status: Done
assignee: []
created_date: '2026-12-22T04:44:34Z'
updated_date: '2026-12-22T04:46:55Z'
labels: []
dependencies: []
priority: high
ordinal: 32000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
8903e3e 盲测复现 ctx 静默误算、叶节点误标、语义错误丢失机器名。final 正确，单独验证两种一元非覆盖。限 CLI、共享报告、公开文档与回归。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 eval 拒绝未知顶层键，正确输入不变，文本及 JSON 明确提示
- [x] #2 outline 文本与 JSON 区分四类状态，validate 语义错误保留已解析机器名
- [x] #3 回归对照 ! 与 not 的独立覆盖，README 可复制并与语法手册同步
- [x] #4 真实 CLI 重放、verify 和生成文件检查通过
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
先重放真实 CLI 并加最小失败测试，再修正输入白名单、状态和错误结果，核查一元非映射，更新公开文档，验证全量和干净目录漂移。
<!-- SECTION:PLAN:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
8903e3e 实测三项缺陷，final 原本正确，! 与 not 分别计入 RuleUnaryBang 与 RuleUnaryNot。先复现红灯再修正。内联或文件输入未知键退出 1，context 退出 0，普通叶状态为 atomic，语义错误保留 Approval。README 六条命令通过。verify 14/14，118 项测试通过，另跑 check-generated 通过，未改技能目录。
<!-- SECTION:FINAL_SUMMARY:END -->
