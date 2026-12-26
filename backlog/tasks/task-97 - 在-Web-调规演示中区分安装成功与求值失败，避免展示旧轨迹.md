---
id: TASK-97
title: 在 Web 调规演示中区分安装成功与求值失败，避免展示旧轨迹
status: To Do
assignee: []
created_date: '2026-12-26T20:59:21Z'
labels:
  - web
  - playground
  - diagnostics
dependencies: []
references:
  - DRAFT-29
  - apps/web/src/emotion-playground.ts
documentation:
  - docs/adr/0014-numeric-expressions.md
priority: medium
type: bug
ordinal: 99000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
DRAFT-29 第 4 项。`#emotion` 从默认信任值 25 的 v1 开始，加入 `scale = 80 / ctx.trust`，将信任值改成 0 并热替换。v2 已安装，求值抛出除零错误，页面却仍展示 v1 的上下文和命中轨迹。范围限于 Web 展示与恢复体验，保持有限数契约和规则引擎行为。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 生产构建中复现该操作时，界面明确显示当前版本、求值失败原因及可用源码位置。旧状态、上下文和规则轨迹须清空或清晰标明旧版本与旧输入，不能被误认作本次结果。
- [ ] #2 热替换、手动重试、预设和回滚触发的求值失败均无未捕获异常或 Promise 拒绝，原有校验诊断和可回滚状态可辨认。
- [ ] #3 回归覆盖将信任值改为 20 后同一规则得到 `scale = 4`、在 0 时回到 v1 可求值，以及字面量 `80 / 0` 在安装前被拒。记录真实浏览器验证结果。
<!-- AC:END -->
