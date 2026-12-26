---
id: TASK-80
title: 翻新异步订单重试和风控基础示例并同步 Web 演示
status: Done
assignee:
  - '@codex'
created_date: '2026-12-26T07:21:47Z'
updated_date: '2026-12-26T07:34:09Z'
labels:
  - examples
  - web
dependencies: []
references:
  - examples/models/basics/order-flow.sc
  - examples/models/basics/risk-order.sc
  - apps/web/src/main.ts
priority: medium
type: enhancement
ordinal: 87000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
来自 DRAFT-21 第一批。异步订单的普通自转移只记录错误，无法真正重试。风控示例缺少支付成功路径，Web 还需要改写快照来选择风险预设。用已有语法和真实 XState v6 行为补齐这两条教学路径。保留 payment-check 的回包展示和 choice 对照。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 订单用模型计数和显式重入重试安全的模拟故障，验证首次成功、重试成功、连续失败最多调用三次、审批超时与取消，保留普通自转移不重启调用的独立反例。
- [x] #2 风控保留规则顺序、阈值和分支，直接通过与复核通过都能支付成功，拒绝和取消路径可验证。
- [x] #3 Web 通过模型输入或事件驱动示例，移除重复重试计数和初始快照绕法，同步演示说明、示例入口与生成物。
- [x] #4 通过真实 Actor、IR、规则与 Web 操作验证，执行全量验证和生成物漂移检查。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 在 Actor 消费侧先复现缺失的重试与支付成功路径，保留旧版非重入反例。
2. 以规则守卫、重入、算术和机器输入更新示例，迁移 Web、IR 测试与示例索引，从构建刷新产物。
3. 回放真实 Actor 与 Web 正反路径，检查规则、生成物和全量套件。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
基线实测，订单首次失败后仍在 charging，retryCount 为 0。旧风控忽略传入的 Medium，收到 PAID 后仍在 charging。

修复后在真实 Actor 中模拟连续 0、1、2、3 次故障，调用次数为 1、2、3、3。retryCount 为 1 和 2 时分别命中 mayRetry#0 与 #1。独立复核覆盖风险分数 80/81、金额 9999/10000、第三次取消与迟到拒绝。Chromium 从生产构建操作首次成功、断网恢复、连续失败、重试中取消、15 秒审批超时及全部六个风控预设。380px 视口无横向溢出。

CLI validate basics 5 个模型零诊断。隔离运行 build:packages、verify（104 个文件，1,076 项，含 13 项 Web 测试）、安装包与单机对照、check-generated 均通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
订单用规则守卫、assign 和 reenter 演示最多两次重试，限定为模拟请求发出前的故障。chargeCard 现在接收订单号、模型计数和取消信号。风控用 input.risk 注入预设，PAID 可进入 paid。已同步 Web、生成物、手册与消费者。保留普通自转移反例和 payment-check 的完整回包演示，后续示例继续留在 DRAFT-21。
<!-- SECTION:FINAL_SUMMARY:END -->
