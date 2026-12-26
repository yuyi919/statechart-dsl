---
id: TASK-89
title: 防止用 createActor 启动 Effect 机器时将接线错误误判为业务失败
status: Done
assignee: []
created_date: '2026-12-26T16:59:33Z'
updated_date: '2026-12-26T18:38:24Z'
labels:
  - effect
  - xstate-v6
  - interop
dependencies: []
priority: high
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
### 来源与影响

TASK-21、TASK-35、TASK-87，见 [ADR 0006](../../docs/adr/0006-checkout-generation.md) 和 [宿主接线表](../../docs/EMIT-PKG.md#effect-与服务绑定)。在 `3d2c164` 复核 XState 6.0.0-beta.14、@xstate/effect 1.0.0-beta.6、Effect 4.2.1。父子机之间的入口限制无法防止宿主把 Effect 根逻辑交给 `xstate.createActor`。若模型将调用失败映射为业务失败，错误接线能产生看似正常的终态。

### 复现与临时用法

用 [Lookup](../../examples/models/effect-checkout/lookup.sc) 的 `implementLookupEffect` 绑定计数后返回 `Result.Ok(Option.Some("ok"))` 的查询。TS 7.1.2 严格检查接受 `createActor(logic).start()`。实测查询调用 0 次，状态为 `done / failed`，`toPromise` 成功兑现 `Result.Err(Timeout())`。同样误接 Checkout 并发送 `PAY` 时，宿主可观察到启动错误，父机仍输出 `"failed"`。

根入口配 `createActor`，`./effect` 配 `createEffectActor`，在 `Effect.scoped` 内 `join` 并提供所需服务。实测正确配对后查询调用 1 次，得到预期成功值，Checkout 返回 `receipt-one` 且审计 1 次。反向误用不保证出现同样症状。

### 待裁定

是否先在接线指南和端到端负例中突出这个误判路径，是否还需提供能检查目标的宿主启动入口。保留现有 XState 公共接线方式和模型业务错误含义，不把宿主启动错误约定成超时。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 以真实 Lookup 和 Checkout 重现接线错误，错误启动不能作为业务失败正常兑现，诊断明确引导 createEffectActor。
- [x] #2 正确的 createActor / createEffectActor、子机、业务失败、依赖推断和取消行为保持，Pure 与 rules 隔离 Effect。
- [x] #3 记录当前 beta 的可验证边界、升级复测要求与使用方式，运行严格类型和实际安装验收。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
承接 DRAFT-23。先用固定版本的公开 API 对照启动与嵌套调用，选择最小可证的防线，写负例再改生成器。核对错误观察、正确宿主及包边界，刷新受管产物。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
8380f02、839b208。基线 Lookup 零次查询却由 toPromise 兑现 Timeout，Checkout 可产生 failed。现误用 createActor 在初始化阶段进入 Actor 的 TypeError 通道，恢复活跃快照也受保护。真实消费端覆盖正确双入口、provide、特殊 ID、纯 initialTransition、快照恢复、嵌套子机、业务拒绝和取消。附加对照中 18 个误接均未调用查询，3 个正确根机都保留结果身份。首次全量验收发现 Node 断言脚本位于 src，现移到 tests 并保留严格检查。pnpm run example:effect 与 node scripts/smoke-effect-pkg.mjs --offline 通过，根入口与 rules 依赖隔离。

839b208 通过 pnpm run build:packages、pnpm run verify（115 文件、1187 测试）和 node scripts/check-generated.mjs。[Ubuntu 与 Windows CI](https://github.com/yuyi919/statechart-dsl/actions/runs/51990788575) 均通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
按 ADR 0018 在生成的 ./effect 根机拒绝已知宿主误接。上游类型仍允许错误组合，升级 beta 时应重验启动与恢复路径。旧包需重新生成。
<!-- SECTION:FINAL_SUMMARY:END -->
