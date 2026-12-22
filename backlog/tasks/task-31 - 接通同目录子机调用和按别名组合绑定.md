---
id: TASK-31
title: 接通同目录子机调用和按别名组合绑定
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:41Z'
updated_date: '2026-12-22T09:10:24Z'
labels:
  - xstate-v6
  - phase-3
dependencies:
  - TASK-30
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
priority: medium
type: feature
ordinal: 47000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
实现跨文件 invoke 引用、参数和输出传递。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 主备别名可使用不同实现，父子同名动作隔离，调用时创建独立实例
- [ ] #2 拒绝循环、别名冲突与错误输入输出，诊断包含来源；父机退出时子机取消
- [ ] #3 invoke primary: PaymentFlow(orderId: ctx.id) 按子机 input 名称校验；同机多别名独立绑定，同一别名不得指向不同子机，父子共享 data/newtype 类型身份
- [ ] #4 仅 emit-pkg 生成组合。单文件或目录 generate 选中含子机的机器须在写入前整体报错并提示 emit-pkg，单独生成无子调用的 PaymentFlow.sc 成功
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
用同目录父子机和主备调用的失败用例锁定语义，拆分语法/符号/IR/单机守卫、输入输出与 DAG 诊断、v6 组合工厂。验证独立安装、类型正负、取消、同名槽、复用和目录不部分写入。同步文档、示例、能力表并做独立复审。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
维护者确认采用显式别名和具名入参，children.primary 接收已绑定子机逻辑。实测两个单机生成文件各自的 newtype 品牌不可互换，独立包共用唯一声明。完成本任务、独立审查与推送后暂停供 Gemini 交叉审查。
<!-- SECTION:NOTES:END -->
