---
id: TASK-21.2
title: 对比共享配置工厂与双 emit 的绑定类型
status: Done
assignee:
  - '@codex'
created_date: '2026-12-22T07:34:35Z'
updated_date: '2026-12-22T07:54:45Z'
labels:
  - xstate-v6
  - phase-0
dependencies:
  - TASK-21.1
documentation:
  - docs/adr/0005-module-binding.md
  - docs/discussions/2026-12-22-xstate-v6-effect.md
parent_task_id: TASK-21
priority: high
type: spike
ordinal: 34000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
同一 IR 分别产出两种实现，统一使用 implement 工厂和按别名组合的 children。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 缺 Action、Actor、子机及错误输入输出均有 TS 负例，同名动作独立且不接受混合运行时
- [x] #2 记录具体泛型和 RequirementsFrom 是否保留服务，缺服务不能无依赖运行，拒绝以 any 或双断言掩盖问题
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 按已锁定 IR 生成共享配置工厂和双 emit 两套入口，绑定宿主 PaymentGateway。
2. 复用消费端对照类型正反例，验证输入输出、同名动作、别名、跨目标和 RequirementsFrom。
3. 本地编译声明并运行真实机器，交由 21.3、21.4 复核轨迹与安装包。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
在 experiments/xstate-v6 执行 pnpm install --offline --frozen-lockfile、pnpm run check:ir、pnpm run generate 及 pnpm exec tsc -p tsconfig.shared.json 和 tsconfig.dual.json，均通过。两套源码各跑同一组 25 个 @ts-expect-error。Effect 父机以 ReturnType<typeof implementPaymentFlowEffect<ChildR>> 接收子机，RequirementsFrom 对父子均等于 PaymentGateway，父或子 Action 增加 Audit 时为 PaymentGateway | Audit。Effect.scoped 后缺网关仍不能 runPromise。生成器无 any 和双断言，XState 自身声明中的动作补丁字段仍含 any。beta.6 具名动作参数必须显式传 self。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
共享工厂和双 emit 都通过严格消费端类型检查与声明生成。临时真实 Actor 探针覆盖 Effect 两套成功、业务拒绝、缺陷与中断。生成器仅支持固定 Checkout IR。完整轨迹、安装及根工作区 lint 隔离由后续集成验证。
<!-- SECTION:FINAL_SUMMARY:END -->
