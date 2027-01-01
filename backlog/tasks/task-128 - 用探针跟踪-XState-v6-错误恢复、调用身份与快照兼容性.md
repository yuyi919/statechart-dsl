---
id: TASK-128
title: 用探针跟踪 XState v6 错误恢复、调用身份与快照兼容性
status: Done
assignee:
  - '@codex'
created_date: '2027-01-01T19:12:44Z'
updated_date: '2027-01-01T19:25:00Z'
labels:
  - xstate-v6
  - testing
  - effect
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/10
  - https://github.com/yuyi919/stateclause/issues/10#issuecomment-8288494299
  - TASK-21.5
  - TASK-37
  - experiments/xstate-v6/probes
documentation:
  - experiments/xstate-v6/probes/README.md
priority: high
type: spike
ordinal: 129000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
复核 #10 的上游语义假设。相同转移在 createActor、纯 transition 和 createEffectActor 下的恢复结果有差异。并行区、同名调用重启、快照上下文漂移还会影响 DSL 能承诺的行为。将当前锁定版本的观测固化为独立实验，升级时可直接复测。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 相同同步异常在三种执行入口有可断言的结果，覆盖 state 与 root 优先级、并行兄弟处理、子任务失败与 onDone 求值失败的区别。
- [x] #2 实测终止与取消清理、模拟完成和取消重启后的调用身份、状态与调用超时，检查子任务是否仍在运行。
- [x] #3 通过 JSON 往返对照未标版本的类型漂移、显式版本拒绝与迁移，并验证静态内联与注册子机恢复。沿用 TASK-37 的 Durable 对照。
- [x] #4 严格 TS 及隔离工作区 check:probes 通过。文档给出版本、单独复现命令、可观察结果和升级重审条件，保持生产行为不变。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 在隔离工作区以同一原生配置对照转移函数、Actor 和 Effect，断言本地、父级、并行错误处理及正常控制路径。
2. 用可控子任务、模拟时钟、JSON 往返独立验证调用完成、超时、身份和快照。沿用既有 Durable 实验，避免真实网络或外部写入。
3. 记录单独复现命令与版本观察，跑严格类型检查、check:probes、隔离实验完整检查及根仓验证。

4. 完整实验与根验证并跑时，已有 #5890 在首个 TICK 尚未处理时触发 Effect.timeout，记录为 0。将计时与首条 TICK 的提交对齐，保留 5 ms 和 0 < count < 1501 的原断言，并发复测。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
首次独立 check:probes 通过。首次全实验中的原 #5890 Effect.timeout 报 TICK 0，其余 19 项通过。记录启动与计时的时序差异，复查修正后的运行区间。

在 Linux、Node 26.15.0、pnpm 12.29.0 上复测 XState 6.0.0-beta.14、@xstate/effect 1.0.0-beta.6 与 Effect 4.2.1。按实验锁文件跑 pnpm run check，3 个 IR、22 个轨迹和 20 个探针全部通过，双方案类型和隔离安装通过。新增 11 项亦通过 --conditions=development。#5890 调整时序后双进程并跑 6 组共 12 次，两种 5 ms 计时器共 24 次均在 TICK 2–31 触发，严格区间断言未放宽。

根仓 pnpm run verify 完成 38/38，148 个测试文件共 1824 项通过，类型、格式、隔离包和生产冒烟通过。node scripts/check-generated.mjs 无漂移，结构粗筛 0 新增。实验不在根仓 TS 粗筛范围，另核对新增用例仅依赖隔离工作区的 XState、Effect 和 Node 公开入口。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
新增 11 项上游回归探针，覆盖同步错误的三种执行入口、提交后的动作、兄弟并行区、调用结果与取消、超时清理和快照迁移。沿用 check:probes 统一运行，命令和观察见 experiments/xstate-v6/probes/README.md。定时探针从首个 TICK 开始计时。只固定锁定版本的实测，未改变 DSL 和宿主 API。TASK-137 与 TASK-140 继续负责恢复语义及持久化边界。
<!-- SECTION:FINAL_SUMMARY:END -->
