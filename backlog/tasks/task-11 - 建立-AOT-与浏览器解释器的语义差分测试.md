---
id: TASK-11
title: 建立 AOT 与浏览器解释器的语义差分测试
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T02:56:54Z'
updated_date: '2026-12-22T04:15:35Z'
labels:
  - compiler
  - runtime
  - testing
dependencies: []
priority: high
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
以同一份 .sc 和同一组 context、event 驱动两条独立路径。一路由编译器生成 TypeScript 并实际执行 evalRule_*WithTrace，另一路用 loadLiveRules 加载后执行 evaluateRuleset。先覆盖 emotion-intake.sc、risk-order.sc 与最小样例。

对照 first、collect、sum、max 的值、派生事实、命中顺序、绑定、兜底和失败类别。明确不可比较的源位置与性能计数。为已决语义提供手写期望值，避免两端同时出错而漏报。使用固定种子覆盖阈值、无命中、多命中、ADT 与乱序 facts。失败输出种子、输入和最小复现，脱离网络可重跑。

验收建议：刻意改变一端的命中顺序或兜底逻辑时测试应失败；修复后把反例纳入固定回归集。评估 CI 常规样例与扩展随机测试的运行成本。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 实际执行生成的 evalRule_*WithTrace 和浏览器 evaluateRuleset，覆盖两份指定样例、最小样例及四种策略
- [x] #2 比较值、facts、命中顺序、绑定、兜底和错误类别，以手写预期校验两端，明确排除项
- [x] #3 固定种子和输入可离线复现，故意变更一端的顺序或兜底会失败，记录常规与扩展测试耗时
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
阶段 1A 用最小 .sc 实际运行生成的 WithTrace 与浏览器解释器，以 ADR 0004 手写预期校验四策略、空聚合与兜底轨迹。后续扩展两份样例和固定种子差分。

阶段 2 复用 Node 模块加载，在两份仓内样例上加入手写轨迹、非空绑定与固定种子边界输入。最小样例覆盖无兜底失败。用反转单端轨迹验证报错定位，实测常规和扩展套件，再运行 pnpm run verify。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
由 DRAFT-9 转入。首批只对照已决规则语义，不依赖推理桥接或 TASK-10 的证明裁定。

阶段 1A 已加入 rule-differential.test.ts，执行 Node 加载的生成模块和 loadLiveRules，按手写预期比较四策略共 10 例，含 collect 重复值、负数 max、空 sum 与显式零兜底。临时反转生成端 wildcard 测试失败，还原后单测通过（581 ms）。vp check 通过，pnpm run verify 49 通过、仅 TASK-6 五项失败。两份样例、非空绑定、失败类别和固定种子扩展仍待完成。

种子 1101/1102。pnpm exec vp test rule-differential 每份样例 16 轮共 607 ms，SC_EXTENDED=1 pnpm exec vp test rule-differential 每份 1024 轮共 956 ms（Linux Node 26 本次实测）。临时反转生成端 __matched，两项失败，固定反例为 emotion-intake 的 insult 70、trust 29、fatigue 65、Harsh(85)，输出单条规则和完整输入。还原后两组均通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
最小样例与两份仓内样例运行生成 TS 和浏览器解释器，对照手写轨迹及无兜底 first 错误。忽略解释器独有的位置、机器名和步数。pnpm run verify 通过 94 项测试及隔离、生产冒烟。
<!-- SECTION:FINAL_SUMMARY:END -->
