---
id: TASK-86
title: 用同一份狼人杀控制模型回放不同人数、阵营与技能配置
status: Done
assignee: []
created_date: '2026-12-26T14:57:03Z'
updated_date: '2026-12-26T17:00:10Z'
labels:
  - examples
  - cqrs
  - host
  - xstate
dependencies:
  - TASK-85
priority: medium
ordinal: 92000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
延伸 TASK-83 与 ADR 0017 的交叉实测。按 DRAFT-22 路线 B，模型管阶段、权限、死亡链与胜负，宿主管动态实体索引、候选计票、顺序和人数聚合。保留 TASK-82 固定版。无新的语言变更、Web 或训练实现。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 单次生成支持 7 / 9 / 12 人、跳号、自定义职业组合、技能多持有人与缺席。保留出局和开枪顺序，拒绝错误时机和身份。
- [x] #2 双入口真实 Actor 覆盖整夜、发言、投票、猎人连锁和同归于尽。守卫与候选值只取自本次串行命令及已接受事实，拒绝不改日志。
- [x] #3 任意事件前缀可投影公屏、各席私有信息和含判胜规则证据的法官视角。末态对齐 GameResult，对照七人固定版。
- [x] #4 记录总源码规模、宿主移交点与实测边界，严格 TS、示例和工作区测试通过。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 将白天样例接入整局。把席位改成带阵营和能力列表的配置，继续使用同一份 Table。
2. 用已记录的事实构造动态索引。权威机接收内部聚合报告并发布领域事件，隔离时钟、聚合与玩家命令。
3. 对照固定版，逐前缀复核隔离、证据和胜负。测量 .sc 与 TS 手写源码并说明局限。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
双入口示例共 12 项，覆盖 4 席跳号、7 / 9 / 12 席、技能兼任、独立库存、同夜行动、连锁枪权与跨日封票。每个日志前缀检查公屏、私有信息白名单及判胜证据。node --disallow-code-generation-from-strings scripts/compare-werewolf.mjs --all-nights 对照固定七人版全部 234 种合法首夜和 3 组主场景，四套 Actor 各 732 步，身份字段对齐后每次命令的视图、回执和结果相同。配置版引用 5 个只读宿主守卫，按两种请求回传死亡名单和人数。模型及类型 616 → 176 行，TS 482 → 571，合计 1098 → 747。保留固定版的子机专项审计作为对照。
ca844e1 的 Ubuntu 工作流 51964474137 中六文件重命名首次运行 5056ms 超过默认 5000ms，Windows 通过。本次仅为同组 3 个完整验证和重命名预览测试设置 15 秒，不变更断言。pnpm run example:werewolf-configurable、build:packages、verify 通过，110 个文件 1130 项，34/34 步，检查无告警。

3d2c164 复核中，宿主直接构造的稀疏 powers 会越过校验。DRAFT-27 记录 Pure 与 Effect 的发牌事实和玩家视图对照，普通 JSON 不含这种数组空槽。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
单一控制模型支持自定义席位和现有能力组合。法官按提交的事实维护索引与票数，阶段、技能授权、枪权和胜负由模型裁决。README 记录回放、开销与限制。
<!-- SECTION:FINAL_SUMMARY:END -->
