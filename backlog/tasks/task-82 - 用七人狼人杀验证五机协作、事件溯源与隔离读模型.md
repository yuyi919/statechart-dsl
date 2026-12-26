---
id: TASK-82
title: 用七人狼人杀验证五机协作、事件溯源与隔离读模型
status: Done
assignee:
  - '@codex'
created_date: '2026-12-26T09:38:44Z'
updated_date: '2026-12-26T10:16:41Z'
labels:
  - examples
  - statechart
  - cqrs
  - testing
dependencies: []
references:
  - DRAFT-21
  - TASK-58
priority: medium
ordinal: 89000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
从 DRAFT-21 拆出七人预女猎。以 WerewolfGame 为唯一指令入口，短命子机裁决夜间行动、顺时针发言、增量投票和死亡链。规则留在 .sc，TS 负责宿主边界、事件存储与纯读模型。无编译器、运行时语义或 Web 页面变更。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 五机共用类型，双入口真实 Actor 通过刀毒、延迟猎人、重复死亡、屠边与同归于尽场景。无宿主规则函数。
- [x] #2 按座号轮麦，跳过死人。发言、过麦及宿主超时均可回放。拒绝插话、无效内容和死人发言，不切麦，写侧不保留发言文本。
- [x] #3 增量计票覆盖反超、平票、全弃票、重复投票与自投拒绝。拒绝回执不写事实流。
- [x] #4 完整领域事件、单调追加和任意前缀重放。公屏、七个隔离座位视图和含规则证据的裁判复盘均只读事件。逐序号校验隐私与终态。
- [x] #5 跨文件 LSP 定义、引用、安全改名与冲突回归，文档入口、工作区构建、全量验证与双平台 CI 通过。
- [x] #6 量化各机行数及五类样板，回写 DRAFT-17/18/19/21 并记录三层 Collection 草稿。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 基于 d0e62f3 设计共享 ADT、玩家/宿主命令与公开、私有、审计事实白名单。以分阶段真实 Actor 场景验证输入与输出。
2. 实施五机与独立示例包。按接受的事实追加，拒绝仅回执。用事件前缀与独立期望检查投影、权限、胜负和回放一致性。
3. 做跨文件 LSP 与独立复核，量化模型样板，更新示例指引及草稿。跑 build:packages、verify、check-generated 和远端双平台验证，推送分支待审。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
### 模型与主路径

[五机同目录模块](../../examples/models/werewolf)用 `WerewolfGame` 独占写入口。四种子机共 6 个调用点，零外部动作、守卫、Actor 槽。通过 `emit-pkg --effect` 生成双入口，在[私有示例包](../../examples/packages/werewolf/README.md)中用同一组指令驱动。每次仅把主机接受的事实追加至单局内存日志。拒绝只回执，时钟分离，原始序号、角色槽、票箱和规则证据仅供法官使用。只重放读侧，不恢复运行中的 Actor。

- 双入口 10 项 Node 专项回归覆盖分刀分毒、重复死亡、开枪/收枪、屠边、夜间同归于尽，以及最后一神开枪将待定狼胜改为平局。核对递增计票、平票反超、全弃票、重复与自投，换位发牌、轮麦、当天过期和跨天超时。非法指令不追加。两端各 10 条有效场次轨迹，共 412 条事实，含零点共校验 432 个事件前缀、3,024 个玩家投影，以及逐前缀公屏与审计回放。独立预期按事件白名单构造，比对整个对象，并对调刀毒、查验和未公开票验证旁观者不可区分。
- 对实际双入口快照独立抽查，插话拒绝后麦位仍为 1，成功后切到 2。稳定状态的 `context`、`getInputs()` 都无发言原文，无遗留子机。临时穷举对照固定乱序座号的 128 种存活子集，夜间和死亡 133,632 组输入对照 Pure / Effect、Live 规则与独立判据，发言和投票双入口合计 46,080 次启动。临时穷举脚本未入库，常驻回归见[测试](../../examples/packages/werewolf/test)。
- 跨文件 LSP 复核两处发言子机调用、输入键与同名上下文、共享 ADT 构造和模式，覆盖定义、引用、双向安全重命名、冲突拒绝与编辑后重解析。专项 5 文件 48 项通过。独立工作树按锁文件安装，从头构建、运行示例、验收 1,112 项和生成物检查通过。初轮类型感知检查提示 Node 测试注册的 Promise 未等待，已显式 await 并增加最后一神反转回归。

### 观测

五台 224 / 64 / 54 / 120 / 111 行，共 573 行，另有共享类型 43 行。座位展开、下一麦、计票、ADT 重建、跨机传递分别涉及 126 / 16 / 75 / 23 / 82 行，重叠去重后 240 行。可用 `node examples/packages/werewolf/measure.mjs` 复测。DRAFT-17/18/19 已补正反例，DRAFT-21 保留其余示例，DRAFT-22 分层评估数据集合、一阶聚合和子状态机集合。

### 最终验收

- 实现提交 `171cd1d` 从 `master` 的 `d0e62f3` 分出。运行 `pnpm run build:packages`、`pnpm run example:werewolf`、`pnpm run verify`、`node scripts/check-generated.mjs` 通过。107 个文件共 1,112 项测试，格式、Lint、类型检查零告警，生产冒烟通过。GitHub [Verify 51932914581](https://github.com/yuyi919/statechart-dsl/actions/runs/51932914581) 的 Ubuntu 和 Windows 均通过 verify 与生成物检查。
- 用最终六文件模块再跑 128 组存活名单，得到与分开验证相同的子机结果。另以猎人被刀、狼 A 被毒、猎人先射已死的狼 A 再改射狼 B 为固定路径，对七个角色槽位的 5,040 种排列全部核对。每局双入口各 8 条事实，加空前缀合计 90,720 个截断点、635,040 个玩家视图，公屏和法官证据同时校验。已在 `e9650a1` 保留此项并实跑通过。示例构建后可按需运行 `node --disallow-code-generation-from-strings examples/packages/werewolf/test/game.test.mjs --all-deals`，常规测试不遍历全部发牌。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
五台 .sc 机器以具名 ADT 和状态参数完成七人预女猎裁决。主机只发布事实和独立回执，宿主通过单局日志生成公屏、分席私有视图及带规则证据的法官复盘。双入口、逐序号隐私、跨文件 LSP、全量和双平台验收通过。已更新 DRAFT-17/18/19/21 并建立 DRAFT-22，建议先验证有序数据集合与聚合。网络鉴权、持久化与写侧恢复不在本示例范围内。未改编译器语义或 Web。
<!-- SECTION:FINAL_SUMMARY:END -->
