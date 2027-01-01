---
id: TASK-131
title: 从一次真实 Live 转移取得有序规则命中证据
status: To Do
assignee: []
created_date: '2027-01-01T19:13:59Z'
labels:
  - runtime
  - live
  - rules
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/10
  - https://github.com/yuyi919/stateclause/issues/11
  - packages/statechart-compiler/src/runtime/machine/expressions.ts
  - packages/statechart-compiler/src/runtime/machine/live.ts
  - packages/statechart-compiler/src/runtime/machine/replay/fixture.ts
documentation:
  - docs/LIVE-MACHINE.md
priority: high
type: feature
ordinal: 137000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
普通守卫提前转入 Allowed 时，事后单独计算 route 也能得到 allow 和 route#0。结果相等仍会误报未执行的臂。宿主既使用真实 Actor，也使用无副作用的 initialTransition 和 transition。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 两种入口都能选择性取得当次实际执行的规则表、值、命中臂和 ruleId，按求值顺序保留重复调用。无需再次执行规则，未执行的表不产生证据。
- [ ] #2 覆盖同裁决绕过规则、拒绝的守卫、短路、match、多规则与异常，区分尝试求值和已提交的状态转移。
- [ ] #3 snapshot.can、多个 Actor、嵌套分发与热更新不会串入其他调用的观测。规则证据可关联机器版本，默认关闭不改变行为。
- [ ] #4 Node 与浏览器通过同一公开接口验证，可与 replay 的实际规则顺序对照。
<!-- AC:END -->
