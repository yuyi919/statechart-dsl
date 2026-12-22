---
id: TASK-47
title: 用探索调查游戏与支付查询验证 DSL 驱动的 Web 交互
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-22T14:02:06Z'
updated_date: '2026-12-22T14:02:15Z'
labels:
  - examples
  - web
  - adt
dependencies:
  - TASK-46
references:
  - apps/web/src/main.ts
  - packages/statechart-compiler/examples/payment-check.sc
documentation:
  - docs/dsl-syntax.md
type: feature
ordinal: 63000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
结合近期新增的内建容器、名义错误和规则失败，验证有进度的非线性探索与异步查询。让使用者能在 Playground 直接操作真实生成的机器，并看清何处仍需宿主协作。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 原创调查 .sc 提供自由探索、线索收集与重访、进度解锁、可恢复错误和多种结局，判定与进度写入留在 DSL，使用内建 ADT、名义错误、嵌套匹配与规则。
- [ ] #2 升级现有支付查询示例，以可运行模型区分查获、查无、业务失败、调用异常及等待或取消，使用新特性并保持手册与示例同步。
- [ ] #3 Web 可直接游玩和操作查询，展示真实状态、线索或结果、源码与图示；重置、切换、键盘与窄屏可用，保留已有示例。
- [ ] #4 真实 Actor 和必要的规则对照覆盖多条探索顺序、重复调查、提前尝试、错误恢复、结局和异步路径。记录实测的 DSL 表达边界与复现步骤。
- [ ] #5 示例可重复生成，全仓验证与隔离制品检查通过；实测浏览器交互和主要布局。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
先核对六个 Web 演示及 v5 对照；独立工作树分别完成调查机器、支付查询升级与 Web 接入。使用真实 v6 Actor 测多条事件序列和不变量，保持 UI 只做输入、展示与外部 I/O；检查源码、图示和规则轨迹。独立复审后通过桌面和移动视口实测，执行 verify、生成漂移和隔离制品验收，记录 DSL 边界。
<!-- SECTION:PLAN:END -->
