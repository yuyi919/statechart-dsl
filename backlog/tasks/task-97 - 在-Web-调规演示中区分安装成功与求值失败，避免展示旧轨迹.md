---
id: TASK-97
title: 在 Web 调规演示中区分安装成功与求值失败，避免展示旧轨迹
status: Done
assignee:
  - '@codex'
created_date: '2026-12-26T20:59:21Z'
updated_date: '2026-12-27T06:30:30Z'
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
- [x] #1 生产构建中复现该操作时，界面明确显示当前版本、求值失败原因及可用源码位置。旧状态、上下文和规则轨迹须清空或清晰标明旧版本与旧输入，不能被误认作本次结果。
- [x] #2 热替换、手动重试、预设和回滚触发的求值失败均无未捕获异常或 Promise 拒绝，原有校验诊断和可回滚状态可辨认。
- [x] #3 回归覆盖将信任值改为 20 后同一规则得到 `scale = 4`、在 0 时回到 v1 可求值，以及字面量 `80 / 0` 在安装前被拒。记录真实浏览器验证结果。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 用生产构建和 Chromium 重放 trust 25 到 0 的错误替换与重试，记录异常、版本、上下文和旧轨迹。
2. 先写自动化反例。让各触发路径共用求值边界，安装诊断与当前版本的求值反馈独立显示，失败时清空旧结果并保留回滚操作。保持编译器和引擎不变。
3. 覆盖动态失败、改 20 恢复、预设、回滚成功和失败、静态除零拒绝及离线调规。复跑 Web 测试、构建并在真实浏览器验收。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
基线 6098ca1 的 production 页面在输入 0 后仍留有 v1 的 trust 25 和轨迹，热替换与重试各抛出一次 Division by zero。新增 3 个 DOM 测试均先失败，含未处理的 Promise 拒绝。修复后 Web 7 个文件 45 项通过，vp check 与生产构建通过。
Chromium 156.0.8078.79 实测热替换到 v2、手动重试、v3 回到 v2、预设与离线 LLM 改写。失败时原上下文和轨迹均空，状态显示对应版本与求值失败，独立提示保留 line 38, offset 706。未捕获页面异常和 Promise 拒绝均为 0。同版 trust 20 得 scale 4，trust 0 回滚 v1 成功，80 / 0 在 L38:18 拒绝安装，未改变版本、历史和有效规则。预设重试保留编辑诊断。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Web 独立展示安装诊断和当前求值结果。求值失败保留已安装规则及回滚能力，清空旧结果并显示引擎原始错误位置。仅增加 happy-dom 测试依赖，不改变规则运行时。
<!-- SECTION:FINAL_SUMMARY:END -->
