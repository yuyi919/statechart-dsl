---
id: TASK-128
title: 用探针跟踪 XState v6 错误恢复、调用身份与快照兼容性
status: In Progress
assignee:
  - '@codex'
created_date: '2027-01-01T19:12:44Z'
updated_date: '2027-01-01T19:12:57Z'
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
- [ ] #1 相同同步异常在三种执行入口有可断言的结果，覆盖 state 与 root 优先级、并行兄弟处理、子任务失败与 onDone 求值失败的区别。
- [ ] #2 实测终止与取消清理、模拟完成和取消重启后的调用身份、状态与调用超时，检查子任务是否仍在运行。
- [ ] #3 通过 JSON 往返对照未标版本的类型漂移、显式版本拒绝与迁移，并验证静态内联与注册子机恢复。沿用 TASK-37 的 Durable 对照。
- [ ] #4 严格 TS 及隔离工作区 check:probes 通过。文档给出版本、单独复现命令、可观察结果和升级重审条件，保持生产行为不变。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 在隔离工作区以同一原生配置对照转移函数、Actor 和 Effect，断言本地、父级、并行错误处理及正常控制路径。
2. 用可控子任务、模拟时钟、JSON 往返独立验证调用完成、超时、身份和快照。沿用既有 Durable 实验，避免真实网络或外部写入。
3. 记录单独复现命令与版本观察，跑严格类型检查、check:probes、隔离实验完整检查及根仓验证。
<!-- SECTION:PLAN:END -->
