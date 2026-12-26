---
id: TASK-98
title: 固定七人版狼人杀 EventStore 原子拒绝含空槽的事件批次
status: To Do
assignee: []
created_date: '2026-12-26T20:59:22Z'
labels:
  - examples
  - werewolf
  - cqrs
dependencies: []
references:
  - DRAFT-29
  - DRAFT-27
  - examples/packages/werewolf/src/store.ts
  - examples/packages/werewolf/test/game.test.mjs
priority: low
type: bug
ordinal: 100000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
DRAFT-29 第 5 项。直接调用固定七人版 `EventStore.commit(new Array<Emission>(1))` 可通过严格 TS 检查，当前返回 Accepted 并使 head 从 2 变为 3，追加的 `undefined` 破坏三类投影。正常 `withGame` 未复现。只保护事件库的公开提交边界，配置版发牌的 `powers` 仍由 DRAFT-27 单独跟踪。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 全空槽、首中尾含空槽及显式缺值的批次全部按无效批次拒绝，不写入任何前缀，`head`、完整日志和任意已提交前缀保持不变。
- [ ] #2 用 Pure 和 Effect 的合法开局事实验证拒绝前后公屏、七席玩家与法官投影一致，后续合法追加序号连续，历史快照仍隔离。
- [ ] #3 补齐直接调用回归，保留合法批次 Accepted、单独 CommandRejected 返回 Rejected、空批及混合非法回执报错的现有契约。
<!-- AC:END -->
