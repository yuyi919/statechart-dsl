---
id: TASK-28
title: 增加机器输入输出与显式上下文赋值
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:39Z'
updated_date: '2026-12-22T08:42:24Z'
labels:
  - xstate-v6
  - phase-3
dependencies:
  - TASK-27
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
priority: medium
type: feature
ordinal: 44000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
先确定初始化、赋值顺序与终态结果，再落地语法和生成。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 输入初始化与终态输出经过类型和运行测试，错误字段或类型定位到源位置
- [ ] #2 支付成功写入 event.output 后可读取凭据，失败路径不会误用旧值
- [ ] #3 赋值右值、转移动作实参及宿主 scope 同读旧快照，entry 与终态输出读新值；字段交换、直接事件、定时、match 及 invoke 均有回归
- [ ] #4 同一转移的动作读取此次 assign 写入的 ctx 字段时发出旧值 Warning，同一补丁重复写键报 Error，诊断指向实际源位置
- [ ] #5 既有 ctx.input、event.output 及普通标识符保持兼容；文档、Mermaid、浏览器验证、默认 v6 输出、独立包和 v5 回退边界一致
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
按确认的原生语义，先锁定支付、字段交换、告警和错误样例，再拆分语法与最小 IR、静态诊断、v6 真实运行与宿主类型、图示与手册。显式 v5 对新语法拒绝生成，旧输入继续回退。通过源码与安装包 tsc、真实 Actor、浏览器、全仓及独立复审后收口。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
维护者已确认 input { orderId: string }，上下文初始化显式读取 input.orderId，output: string | null，final paid output ctx.receipt。原生浅补丁位于目标和 / 动作之间，例 onDone -> paid assign { receipt = event.output } / audit(ctx.receipt)。动作读取旧值时提示改传 event.output 或移到目标态 entry。
<!-- SECTION:NOTES:END -->
