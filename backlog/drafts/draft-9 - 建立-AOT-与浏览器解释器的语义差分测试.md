---
id: DRAFT-9
title: 建立 AOT 与浏览器解释器的语义差分测试
status: Draft
assignee: []
created_date: '2026-12-22T02:56:54Z'
labels: []
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
以同一份 .sc 和同一组 context、event 驱动两条独立路径。一路由编译器生成 TypeScript 并实际执行 evalRule_*WithTrace，另一路用 loadLiveRules 加载后执行 evaluateRuleset。先覆盖 emotion-intake.sc、risk-order.sc 与最小样例。

对照 first、collect、sum、max 的值、派生事实、命中顺序、绑定、兜底和失败类别。明确不可比较的源位置与性能计数。为已决语义提供手写期望值，避免两端同时出错而漏报。使用固定种子覆盖阈值、无命中、多命中、ADT 与乱序 facts。失败输出种子、输入和最小复现，脱离网络可重跑。

验收建议：刻意改变一端的命中顺序或兜底逻辑时测试应失败；修复后把反例纳入固定回归集。评估 CI 常规样例与扩展随机测试的运行成本。
<!-- SECTION:DESCRIPTION:END -->
