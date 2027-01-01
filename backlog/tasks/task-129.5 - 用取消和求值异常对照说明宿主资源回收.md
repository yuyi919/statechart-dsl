---
id: TASK-129.5
title: 用取消和求值异常对照说明宿主资源回收
status: To Do
assignee: []
created_date: '2027-01-01T19:13:28Z'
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
