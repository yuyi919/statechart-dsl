---
id: TASK-140
title: 评估模型版本、快照兼容性和在途任务恢复
status: Done
assignee:
  - '@codex'
created_date: '2027-01-01T19:14:43Z'
updated_date: '2027-01-01T21:56:21Z'
labels:
  - runtime
  - xstate-v6
  - persistence
dependencies:
  - TASK-128
references:
  - https://github.com/yuyi919/stateclause/issues/10
  - https://github.com/yuyi919/stateclause/issues/10#issuecomment-8288494299
  - TASK-37
  - packages/statechart-compiler/src/runtime/rule-store.ts
documentation:
  - experiments/xstate-v6/probes/README.md
  - docs/LIVE-MACHINE.md
  - docs/discussions/handoffs/TASK-140/development.md
  - experiments/xstate-v6/probes/recovery.md
  - docs/discussions/handoffs/TASK-140/review.md
  - docs/discussions/handoffs/TASK-140/final.md
priority: medium
type: spike
ordinal: 146000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
相同状态名下将 n 从 number 改为 string，未声明模型版本且无上下文校验时，restoreActor 可以接受旧数字。Store 的发布序号不能充当模型兼容承诺。复用 TASK-37，限定评估与宿主建议。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 对照无版本、显式版本、迁移、非法状态路径与上下文漂移，区分发布序号、模型身份及执行身份，说明迁移后的校验责任。
- [x] #2 复核裸快照与完整 Durable 检查点的收件箱差异和在途任务重启，给出幂等键、检查点与重启边界，注明尚未验证的崩溃场景。
- [x] #3 形成可审查的支持矩阵和裁定条件。维持 Store 只负责安装编译结果，不隐式迁移运行中 Actor 或承诺恰好一次执行。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 复用 TASK-37、TASK-128，复测旧上下文、版本、路径和显式迁移，再以错配身份和不完整迁移检验校验边界。核实 Live Store 的安装序号与 Actor 归属。
2. 复测收件箱与在途写入，在隔离实验增加可重复的宿主去重对照，记录适用窗口和反例。
3. 给出支持矩阵、重启边界和裁定条件，跑严格类型、独立实验与根仓相关检查。范围限实测及宿主建议。

4. 组合验证。TASK-137 与 TASK-140 各自新增了同名探针。保留初审通过的 TASK-137 原路径，另存本项的完整探针并同步复现命令。核对两方原文件内容，复测组合后的实验和相关宿主用例。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
实施第一轮。独立探针和支持矩阵位于 experiments/xstate-v6/probes/recovery.test.ts 与 recovery.md。已复测无版本、同版漂移、非法路径、错误身份和迁移前后校验。未消费的完成消息依赖完整检查点，取信后未转移就保存仍会丢信。活跃子任务在执行恢复效果后再次发起请求，保留业务键和收据的替身写入 1 次，关闭去重则写入 2 次。未验证进程崩溃、磁盘故障或并发宿主。Store 与生产行为未改。

Node 26.15.0、pnpm 12.29.0。实验 pnpm run check 通过 3 个 IR、22 个轨迹、27 个探针，两套方案类型与隔离安装通过。恢复专项 14 项、development 条件下新增 7 项通过。编译器构建 4/4，根仓关联测试 6 文件 87 项通过，结构 0 新增 0 过期，格式及生成物检查通过。真实 Live 复现命令见 docs/discussions/handoffs/TASK-140/development.md。保留 In Progress 等待独立复核。

组合复验。fc6e9c5 解决 TASK-137 和 TASK-140 同名新增探针的合并冲突。首轮本项 recovery.test.ts 已移至 experiments/xstate-v6/probes/snapshot-recovery.test.ts，原路径由 TASK-137 保留。两份探针均与各自原提交逐字节相同。本项 14/14、TASK-137 排队动作单例 1/1、开发条件组合 32/32。完整实验 3 个 IR、22 个轨迹、44 个探针全通过，类型和双方案隔离安装通过。根仓 9 文件 119 项、格式、生成物和差异检查通过。复验命令见开发记录第二轮，仍等待独立审查。

独立终审 b89f485 核准 AC 1–3。开发、初审和隔离终审各自的复现记录见 docs/discussions/handoffs/TASK-140/。fa65ea2 整仓测试 2001/2001，类型、构建、独立打包、Web 与生成物校验通过。研究验收不代表后续语言提案获准实施。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
TASK-140 已按开发交接、独立初审、隔离终审三阶段核验。验收与边界见 docs/discussions/handoffs/TASK-140/final.md（b89f485）。fa65ea2 整仓测试 2001/2001，类型、构建、独立打包、Web 与生成物校验通过。研究验收不代表后续语言提案获准实施。
<!-- SECTION:FINAL_SUMMARY:END -->
