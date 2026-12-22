---
id: TASK-29
title: 支持参数化状态与 Typestate 约束
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:40Z'
updated_date: '2026-12-22T09:00:03Z'
labels:
  - xstate-v6
  - phase-3
dependencies:
  - TASK-28
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
  - docs/ROADMAP.md
priority: medium
type: feature
ordinal: 45000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
区分机器输入、状态局部输入与共享上下文。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 转移缺参、错参及未满足进入约束均被拒绝，where 不隐式赋值
- [x] #2 离开状态后局部输入不泄漏，已安装声明可按快照窄化
- [x] #3 docs/GLOSSARY.md 区分 Machine Input、Context、State Input、Typestate 和 Output，README 与架构文档链接到对应说明并与 ADR 0005 一致
- [x] #4 外部进入参数化状态须按声明传参，普通自转移与子态指向已激活祖先禁止传参，无参保留现有输入且不重跑 exit、entry、invoke
- [x] #5 状态体内 input 只读取直接所属状态参数，离开即消失，和机器初始化 input、ctx.input 及已有模式绑定互不混淆
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
先锁定外部进入、自身、祖先和 where 正反例，再独立实现语法/IR、作用域/类型校验、运行时/声明、图示和文档。用 native beta.14 与已安装包验证，复核直接所属状态、拒绝传参、缺参和父态生命周期。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
维护者确认 state Failed(reason: string)、-> Failed(event.reason)、state Settled where { receipt: string } 与 input.reason。显式重入留 TASK-32。实测 beta.14 子态使用 #Demo.Failed 直接转向父态会触发退出再进入并丢失 input，需对已激活参数化目标单独生成保留状态的转移。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
交付直接状态参数、静态初始参数和 where。按维护者裁定保留参数化状态自身及已激活祖先的输入和生命周期。验证发现的 beta.14 复合态自转移丢子输入用无目标转移规避。独立复审修复路径读取与 Mermaid 标题遮盖。全仓 277 测试、14/14、漂移、Chromium SVG、安装包与单机类型窄化及真实轨迹通过。where 采用声明和当前转移可证明的信息，不推断多步历史。
<!-- SECTION:FINAL_SUMMARY:END -->
