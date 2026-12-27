---
id: TASK-98
title: 固定七人版狼人杀 EventStore 原子拒绝含空槽的事件批次
status: Done
assignee:
  - '@codex'
created_date: '2026-12-26T20:59:22Z'
updated_date: '2026-12-27T06:32:16Z'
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
- [x] #1 全空槽、首中尾含空槽及显式缺值的批次全部按无效批次拒绝，不写入任何前缀，`head`、完整日志和任意已提交前缀保持不变。
- [x] #2 用 Pure 和 Effect 的合法开局事实验证拒绝前后公屏、七席玩家与法官投影一致，后续合法追加序号连续，历史快照仍隔离。
- [x] #3 补齐直接调用回归，保留合法批次 Accepted、单独 CommandRejected 返回 Rejected、空批及混合非法回执报错的现有契约。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 复用固定七人版 Pure 与 Effect 开局及实际下一次有效操作的事实，直接调用 EventStore.commit 增加失败回归。
2. 按索引检查每个自有槽位，先验证整个批次再追加。保持空批、单独 CommandRejected、混合回执与历史隔离的契约，配置版不动。
3. 逐个前缀比对完整日志、公屏、七席和法官视图，检查之后的合法追加序号，跑双入口与工作区集成测试。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
旧版在 Pure、Effect 直接提交空槽时均未抛出，新增两例均以 Missing expected exception 失败。改为逐个索引检查自有槽位，先在本地生成条目，通过整批检查和 structuredClone 后才写入。空批与单独拒绝回执保留原行为。
实测两入口各 10 种坏批次，覆盖全空槽、首中尾缺位、原型继承槽、显式 undefined / null。每次核对 head、完整日志和所有前缀的公屏、七席玩家、法官投影。随后追加真实夜间行动与原机日志一致，序号连续，修改旧快照不影响历史。build:unit、无动态执行的 12 个 node:test、工作区 3 个集成测试、vp check 均通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
固定七人版 EventStore.commit 在任何缺位时原子拒绝整批，合法批次、回执与历史隔离契约保持。配置版发牌维持 DRAFT-27 范围。
<!-- SECTION:FINAL_SUMMARY:END -->
