---
id: DRAFT-38
title: 评估 emit 与 raise 发送无参事件时误写空括号的诊断
status: Draft
assignee: []
created_date: '2027-01-01T21:14:21Z'
labels:
  - dsl
  - parser
  - diagnostics
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
来源为 [TASK-129.1 第二轮隔离终审的事件发送对照](../../docs/discussions/handoffs/TASK-129.1/final.md)。终审在共同基线 `e67a713` 和候选 `36877c3` 均复现，登记时在 `31cfd03` 复核。TASK-33 区分内部派发和对外通知，TASK-129.1 已覆盖无参宿主声明与调用。本项单独讨论事件发送位置的提示。

## 现象与影响

在仓库根执行 `pnpm run build:packages` 后，运行终审记录末尾的 Node 探针。对同一台机器的 `on GO -> B / emit OK()` 和 `on GO -> B / raise D()`，两处事件名分别指向已声明的无参通知和内部事件。检查却先在 `OK` 或 `D` 处报缺少右花括号，又报告找不到名为 `emit` 或 `raise` 的动作。两条诊断均无专用代码。用户可能误改结构或补写无关的动作声明。相同位置的宿主动作 `log()` 已能得到 `empty-host-arguments`。

## 已验证的绕法

无载荷时保留事件前缀和事件名，只去掉空括号。`emit OK`、`raise D` 和裸动作 `log` 经 `validateStatechartSource` 校验均为零诊断。该写法只适用于无参事件，有载荷时仍需提供实参。两种发送操作在 TASK-129.1 修改前后均有相同现象，宿主声明与调用的既定验收不受影响。

## 待维护者裁定

评估[文法中 ActionCall 对应的恢复路径](../../packages/statechart-compiler/src/language/statechart.langium#L432)能否定位到误写的空括号，给出保留前缀的合法写法。需决定单设事件发送诊断还是复用 `empty-host-arguments`，并核对如何避免级联误报。另以 `actions { emit raise }` 验证，同一位置的 `/ emit`、`/ raise`、`/ emit OK` 和 `/ raise D` 目前均合法。应保留同名宿主动作与事件发送的区分。
<!-- SECTION:DESCRIPTION:END -->
