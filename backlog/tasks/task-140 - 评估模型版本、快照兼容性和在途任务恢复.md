---
id: TASK-140
title: 评估模型版本、快照兼容性和在途任务恢复
status: To Do
assignee: []
created_date: '2027-01-01T19:14:43Z'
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
- [ ] #1 对照无版本、显式版本、迁移、非法状态路径与上下文漂移，区分发布序号、模型身份及执行身份，说明迁移后的校验责任。
- [ ] #2 复核裸快照与完整 Durable 检查点的收件箱差异和在途任务重启，给出幂等键、检查点与重启边界，注明尚未验证的崩溃场景。
- [ ] #3 形成可审查的支持矩阵和裁定条件。维持 Store 只负责安装编译结果，不隐式迁移运行中 Actor 或承诺恰好一次执行。
<!-- AC:END -->
