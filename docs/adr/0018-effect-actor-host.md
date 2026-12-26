# ADR 0018 · 在模型执行前识别误用的 Effect 根机宿主

状态 `Accepted`

## 动机

[ADR 0006](0006-checkout-generation.md) 记录了上游允许宿主混用。DRAFT-23（TASK-89）在 `3d2c164` 复现了更难察觉的结果。将 `implementLookupEffect` 的逻辑交给 `createActor` 后，`query` 调用零次，`toPromise` 仍兑现 `Result.Err(Timeout())`。同样启动 Checkout 并发送 PAY，父机能以 `"failed"` 结束。两者都让接线错误混入了业务数据。

## 决策

限定在生成的 `./effect` 入口。保留 [原有工厂和启动 API](../EMIT-PKG.md#effect-与服务绑定)，在工厂返回的机器上检查首次初始化，包含 `provide` 产生的新机器。发现本地 XState 根 Actor 时，用指明机器和 `createEffectActor` 的 `TypeError` 终止启动。活跃快照从 `xstate/persist` 恢复会跳过初始化，在启动钩子中同样检查。通过 Actor 的错误通道观察，不要求 `start()` 直接抛出。

依据锁定的 `xstate@6.0.0-beta.14` 与 `@xstate/effect@1.0.0-beta.6` 的实测调用约定：

- `createActor` 用具体 Actor 作为初始化作用域。其公开 `address` 以 `/` 分段，根只有一段，ID 中的斜杠会编码。
- `createEffectActor` 用纯转移驱动根机，作用域没有这个地址。它启动的本地子机有多段地址，必须放行。直接调用 `initialTransition` 的纯计算也应保持可用。
- 这是对已知错误接线的运行时检查。上游类型仍允许混用，不据此识别任意自定义宿主，也不拦截把 Pure 逻辑交给其他解释器。

## 取舍与回滚

仅加警告或额外启动函数无法保护已调用 `createActor` 的宿主。改写全局 XState 类型、读取私有宿主表或识别异常文案会耦合无关消费者或依赖内部实现。只检查 `start` 也太迟，首次转移已经计算，初态终结时甚至可能跳过它。选择在生成入口集中封装检查，不增加模型动作、状态或 Effect 服务需求。

`.sc` 词法、类型、业务错误、取消、Pure、规则求值与浏览器均不变。升级任一 beta 时先重跑 `pnpm run example:effect`、`node scripts/smoke-effect-pkg.mjs` 和 `pnpm run verify`。若宿主约定变化，优先采用上游正式检测接口；不能保持正确根机、子机及类型推断时，撤回该入口的检查并重新评审。
