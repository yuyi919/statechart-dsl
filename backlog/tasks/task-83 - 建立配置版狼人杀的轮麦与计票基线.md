---
id: TASK-83
title: 建立配置版狼人杀的轮麦与计票基线
status: Done
assignee: []
created_date: '2026-12-26T14:37:18Z'
updated_date: '2026-12-26T14:40:20Z'
labels:
  - examples
  - xstate
  - host
dependencies: []
priority: medium
ordinal: 90000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
按 DRAFT-22 路线 B 在独立示例内验证宿主集合运算。保留 TASK-82 七人版，用现有语法固定 DRAFT-13 与 DRAFT-17 的四组对照基线。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 同一份生成物接受 7、9、12 人配置和非连续存活名单，顺次轮麦、过麦与超时分开，拒绝不追加事实。
- [x] #2 宿主按已提交记录推导候选票数和下一麦，模型决定计票资格、封箱与放逐，覆盖全弃、平票和反超。
- [x] #3 严格编译并对照 Pure / Effect 的回执、事件前缀和公开时点，记录守卫短路基线。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 建立私有工作区示例与现有语法的白天模型，接入 Vite+。
2. 用纯函数预览、按事件提交，覆盖非法输入、重入投递与读侧隔离。
3. 回放多套配置，保存 6 条拒绝转移的测试基线。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
从 6a7dc9d 的现有文法生成 Table。pnpm run build:packages、pnpm run example:werewolf-configurable、三组工作区测试（8 项）与文档漂移（6 项）通过。严格编译通过，Node 禁用字符串代码生成，Pure 与 Effect 回放 7 / 9 / 12 席和非连续名单，验证拒绝不入账、并发重复投票、反超、平票、全弃和最后一票公开时点。单独最小轮麦门禁按 SPEAK / PASS / TIMEOUT × 日期 × 存活状态得到每端 12 例、9 拒绝、6 次宿主调用。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
保留七人版。新增独立白天基线与验证入口。整局与职业配置在语法对照后继续。
<!-- SECTION:FINAL_SUMMARY:END -->
