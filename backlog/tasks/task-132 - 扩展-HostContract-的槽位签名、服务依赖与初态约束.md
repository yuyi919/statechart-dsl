---
id: TASK-132
title: 扩展 HostContract 的槽位签名、服务依赖与初态约束
status: To Do
assignee: []
created_date: '2027-01-01T19:14:00Z'
labels:
  - runtime
  - host-contract
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/10
  - https://github.com/yuyi919/stateclause/issues/11
  - packages/statechart-compiler/src/runtime/contracts/host.ts
  - packages/statechart-compiler/src/runtime/contracts/outline.ts
  - packages/statechart-compiler/src/runtime/contracts/signature.ts
documentation:
  - docs/LIVE-MACHINE.md
priority: high
type: feature
ordinal: 138000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
现有 exact 只覆盖指定的事件与规则表集合。模型可以通过这些检查却声明额外 action 或要求新服务。宿主需要在安装版本、执行任何回调之前完成静态准入。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 可选地校验 actions、guards、actors、delays 的名称、种类、入参、返回或失败类型及要求的服务，允许宿主显式声明空白名单。
- [ ] #2 支持指定初态、限制模型能力，并明确缺省与 exact 的组合。类型等价写法不误报，新增未授权项或漏项给出路径和位置。
- [ ] #3 validate、outline、Live 和热更新共用同一份校验。违约不会调用宿主或覆盖旧版，未启用新选项时兼容既有单机契约。
<!-- AC:END -->
