---
id: TASK-139
title: 为动态父子机定义内存模块与按别名绑定的边界
status: To Do
assignee: []
created_date: '2027-01-01T19:14:42Z'
labels:
  - runtime
  - modules
  - xstate-v6
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/10
  - https://github.com/yuyi919/stateclause/issues/10#issuecomment-8288494299
  - TASK-31
  - packages/statechart-compiler/src/v6/invoke.ts
  - packages/statechart-compiler/src/runtime/machine/lower.ts
documentation:
  - docs/adr/0005-module-binding.md
priority: medium
type: feature
ordinal: 145000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
AOT 可绑定同目录子机，动态入口在 child invoke 上返回 unsupported-feature。需要让动态协议复用子机，同时保持现有单机加载与契约的独立性。先评审受信任模块范围与入口形式。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 明确模块入口、父机选择、子机来源及绑定身份。现有单机 HostContract 保持自包含，未授权模块、重名、环和缺失引用有确定诊断。
- [ ] #2 同一子机经两个别名启动独立实例，参数和输出经校验，取消、完成和失败行为与 AOT 对照，不能与同名宿主 actor 混绑。
- [ ] #3 Node 和浏览器可用内存材料验证。无需文件系统或动态执行源码，子机错误不能替换已安装的模块版本。
<!-- AC:END -->
