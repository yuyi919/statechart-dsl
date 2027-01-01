---
id: TASK-131
title: 从一次真实 Live 转移取得有序规则命中证据
status: Done
assignee:
  - '@codex'
created_date: '2027-01-01T19:13:59Z'
updated_date: '2027-01-01T21:06:36Z'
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
  - docs/discussions/handoffs/TASK-131/development.md
  - docs/discussions/handoffs/TASK-131/review.md
  - docs/discussions/handoffs/TASK-131/final.md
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
- [x] #1 两种入口都能选择性取得当次实际执行的规则表、值、命中臂和 ruleId，按求值顺序保留重复调用。无需再次执行规则，未执行的表不产生证据。
- [x] #2 覆盖同裁决绕过规则、拒绝的守卫、短路、match、多规则与异常，区分尝试求值和已提交的状态转移。
- [x] #3 snapshot.can、多个 Actor、嵌套分发与热更新不会串入其他调用的观测。规则证据可关联机器版本，默认关闭不改变行为。
- [x] #4 Node 与浏览器通过同一公开接口验证，可与 replay 的实际规则顺序对照。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 固定同终态绕过、拒绝与短路、重复与 match、启动与异常正反例，并对照 replay 现有规则顺序。
2. 复用 Live 选择器的一次实际求值。在 XState 转移边界隔离每次观测，关联机器版本，区分求值尝试与状态提交，显式开启。
3. 用多个 Actor、嵌套调用、snapshot.can 和 Store 更新验证隔离；补齐 Node 与浏览器接口、文档和消费验证。
4. 运行编译器构建、严格类型、边界审计与相关回归，将实测与限制写入 docs/discussions/handoffs/TASK-131/development.md。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
开发第一轮完成。loadLiveMachine 与 createLiveMachineStore 的可选 onRuleTrace 复用真实求值结果，按机器版本、Actor 和调用隔离。computed、committed、unhandled、error 分开表达纯计算、提交、未处理和异常。开发证据与可独立执行的复现脚本见 docs/discussions/handoffs/TASK-131/development.md。

专项起初 9 例失败，新增启动动作异常反例后修正报告时机。最终专项 13 项通过，相关回归合计 13 文件 187 项通过。编译器构建、类型、lint、模块审计、隔离声明消费、浏览器包与 Chromium 156 实测通过。等候独立审查及协调者排队的整仓门禁，AC 全部保留未勾选。

独立终审 ea18558 核准 AC 1–4。开发、初审和隔离终审各自的复现记录见 docs/discussions/handoffs/TASK-131/。6e7ea5a 整仓测试 1935/1935，类型、构建、独立打包、Web 与生成物校验通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
TASK-131 已按开发交接、独立初审、隔离终审三阶段核验。验收与边界见 docs/discussions/handoffs/TASK-131/final.md（ea18558）。6e7ea5a 整仓测试 1935/1935，类型、构建、独立打包、Web 与生成物校验通过。
<!-- SECTION:FINAL_SUMMARY:END -->
