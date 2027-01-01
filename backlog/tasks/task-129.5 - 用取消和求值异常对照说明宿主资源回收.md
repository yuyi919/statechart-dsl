---
id: TASK-129.5
title: 用取消和求值异常对照说明宿主资源回收
status: In Progress
assignee:
  - '@codex'
created_date: '2027-01-01T19:13:28Z'
updated_date: '2027-01-01T19:51:26Z'
labels:
  - dx
  - runtime
  - docs
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/10
  - https://github.com/yuyi919/stateclause/issues/10#issuecomment-8288494299
  - TASK-127
documentation:
  - docs/LIVE-MACHINE.md
  - docs/discussions/handoffs/TASK-129.5/development.md
parent_task_id: TASK-129
priority: medium
type: docs
ordinal: 135000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
负责 LIVE-MACHINE 中可运行的资源释放示例。异常终止时仅观察状态名会误判运行状况。独立动作启动的资源也不受子 Actor 的取消信号直接管理。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 分别演示正常取消与求值异常，断言状态、错误订阅、exit、在途 invoke 的 AbortSignal 和幂等资源释放次数。
- [ ] #2 说明状态名可能不变、终止后 CANCEL 无效以及不响应 signal 的工作仍需宿主清理。只依赖当前公开 API。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
用同一份公开 API 模型运行正常取消和求值出错两条路径，逐项断言状态、订阅、exit、在途调用信号和宿主幂等释放。整理为 LIVE-MACHINE 中可复制执行的示例，重跑文档原文并验证终止后 CANCEL 无效。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
开发核验通过，等独立审查。文档原文在编译器公开根入口运行，正常取消打印 Cancelled done，除零打印 Loading error。两次均中止调用并释放计时器 1 次，仅正常取消执行 exit。去掉错误订阅中的清理后，反例按预期退出 1。build:packages 7/7，docs-drift、live-machine、live-machine-differential 共 33/33，定向 vp check 通过。复现步骤见开发交接。
<!-- SECTION:NOTES:END -->
