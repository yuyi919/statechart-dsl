---
id: DRAFT-27
title: 配置版狼人杀发牌时识别 powers 数组空槽
status: Draft
assignee: []
created_date: '2026-12-26T16:59:38Z'
updated_date: '2026-12-26T16:59:38Z'
labels:
  - examples
  - werewolf
  - validation
dependencies: []
priority: low
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
### 来源与影响

TASK-86，基线 `3d2c164`。[roster](../../examples/packages/werewolf-configurable/src/board.ts) 对原始数组调用 `some` 校验后才做展开。`some` 跳过空槽，展开后空槽变成 `undefined`，超出 [Power](../../examples/models/werewolf-configurable/table.sc) 允许值。影响 TypeScript / JavaScript 宿主直接构造的稀疏数组，常规 JSON 不存在空槽。

### 复现与临时用法

狼、神、民各一席，神的 `powers` 传 `new Array<Power>(1)`，另外两席传 `[]`。实测 Pure 和 Effect 都接受输入，`DealCommitted` 及 `playerView(2).self.powers` 各出现 `[undefined]`。无技能使用空数组 `[]`。现可在宿主调用前对数组先做 `Array.from(powers)`，使空槽显式化后交给校验器。两端均拒绝该反例并报 `Invalid roster`，`[]` 均正常。

### 待裁定

是否在示例接收配置时先快照、再校验并复用同一数组，将稀疏配置与未知技能、重复技能一同拒绝。保持核心语言及固定七人版不变。
<!-- SECTION:DESCRIPTION:END -->
