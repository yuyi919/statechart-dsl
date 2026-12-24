# 2026-12-22 · 从 XState v5 能力补齐到 v6 模块编译与 Effect 绑定

本次讨论以 `c2e88da` 的 [v5 能力表](../XSTATE-COVERAGE.md)为起点，综合两份 Gemini 调研、发布包复核与维护者裁定。下文保留讨论过程和反例。[ADR 0005](../adr/0005-module-binding.md) 记录已采纳边界。[ADR 0015](../adr/0015-single-target.md) 已撤销讨论中的旧版本回退选项。文中 API 和语法均为设计示意，讨论时生成目标为 XState 5.19.2。现行 v6 语法见[机器输入、上下文赋值与终态输出](../DSL-SYNTAX.md#机器输入上下文赋值与终态输出)、[纯路由与容器完成](../DSL-SYNTAX.md#纯路由与容器完成)和[同目录子机调用](../DSL-SYNTAX.md#同目录子机调用)。

## 为什么调整原计划

最初计划先补 v5 的容器行为、输入输出、守卫组合和状态路由，再处理同目录复用、包生成与 Effect。审查发现模块边界决定类型身份、实现归属和依赖传播，若最后才定义，新增语法需要重复适配。v6 的函数式转移又能直接保留局部绑定，因此先验证 v6 和最小安装包，再扩大语法。

现有生成器为 match 每个候选生成独立守卫，动作参数还可能重算规则。对同一事件的一次转移决策，目标是在函数内求值一次，依次匹配并复用结果。独立 choice 必须选定目标，不能入队动作。把带动作的 match 改写成 choice 会丢失行为。守卫拒绝时也要验证父态能继续处理事件。

## 发布包复核改变了哪些判断

- 原示例的 XState beta.3 不满足适配器 beta.5 所需的 ^6.0.0-beta.11。改用 [xstate 6.0.0-beta.14](https://www.npmjs.com/package/xstate/v/6.0.0-beta.14)、[@xstate/effect 1.0.0-beta.6](https://www.npmjs.com/package/@xstate/effect/v/1.0.0-beta.6)、[effect 4.2.1](https://www.npmjs.com/package/effect/v/4.2.1)。这是隔离实验的精确基线，尚未切换工作区。
- 前次探针将函数式 GO 转移经 machineToJSON 导出，结果含 @code。数据 CLI 的 validate 和 simulate 均报告 EVALUATOR_REQUIRED。序列化还可能省略运行时来源。保留 DSL 校验、纯数据结构验证、TypeScript 类型检查与真实 Actor 轨迹四层证据。浏览器继续只解释 facts 和 ruleset，维持零 eval。
- PaymentFlow 反例中 receipt 初值为 null，声明 Settled 的上下文约束不会写入支付凭据。成功转移需显式写入 event.output。无子态的 Settled 在探针中保持 active，单写 onDone 无法进入 Paid。可以直接完成或建模真实的完成条件。
- Machine Input 属于创建时，Context 跨状态共享，State Input 只在激活期间有效，Typestate 约束共享数据，Output 交给调用方。先设计赋值再要求进入目标态时满足约束。types<T>() 仅提供静态类型，运行时 Schema 另议。

## 为什么采用单机装配

Checkout 和 PaymentFlow 都声明 logAudit。若把槽位摊平，调用方无法独立替换支付审计。同一个支付定义还可能在主备通道使用不同实现。按调用别名传入已绑定逻辑可以复用子机，也让父机无需了解孙机的实现。

```ts
const payment = implementPaymentFlow({
  actions: { logAudit: auditPayment },
  actors: { chargeCard },
})
const checkout = implementCheckout({
  actions: { logAudit: auditCheckout },
  children: { paymentFlow: payment },
})
```

Effect 入口使用同形的 implementCheckoutEffect。服务只在宿主映射中指定模块和导出，保持跨包身份一致。纯入口的 Promise 拒绝值按 unknown 处理。Effect 调用可能携带 EffectFailure 和原始 Cause，不能把缺陷或中断当成支付被拒。必须等待的落库操作用 invoke，后台日志不能决定业务完成。

### TASK-31 确认的调用边界

维护者确认显式写别名和具名入参，如 `invoke primary: PaymentFlow(orderId: ctx.id)`。别名决定宿主绑定，机器名决定输入输出契约。两个单机文件分别生成的 `newtype` 品牌无法互换。为共享类型身份，[组合示例](../EMIT-PKG.md#按别名绑定子机)使用同一个生成包，单文件和目录 `generate` 在选中任何调用子机的机器时都须在写入前拒绝整批生成。Effect 服务映射仍属于实验。

## 最小实验与尚未裁定的选择

手写一个 Module IR，包含 Checkout、PaymentFlow、共享 ADT、带输入输出的调用、一个 chargeCard 契约、一个 PaymentGateway 服务、两个同名动作和一次 match。先不扩展 Grammar。用同一组消费者验证共享配置工厂和同 IR 双 emit，比较公开声明推导、调试路径与产物体积。若共享工厂依赖 any、双重断言或丢失子机 Requirements，选择双 emit。若两者均失败，保留 v5 并记录失败证据。

上游风险按行为复验。讨论时 [#5890](https://github.com/statelyai/xstate/issues/5890) 与 [#5867](https://github.com/statelyai/xstate/issues/5867) 已关闭，仍需覆盖自发事件下的计时器与三级取消。[#5892](https://github.com/statelyai/xstate/issues/5892) 仍开放，父机可能尚未消费已完成子机的回复。暂不承诺异步子机跨重启恢复。

后续顺序为可行性验证、模块与制品、既有语义迁移、声明式扩展、Effect 正式接入、工具与恢复能力评估。具体表面语法、运行时 Schema、总装配工厂和 Durable 支持保留讨论空间。执行进度以 Backlog 为准。

## Backlog 索引

| 阶段 | 编号                  | 可交付成果                                           |
| ---- | --------------------- | ---------------------------------------------------- |
| 0    | TASK-21、21.1 至 21.5 | 隔离样例、双方案类型对照、运行轨迹、安装包与上游边界 |
| 1    | TASK-22 至 24         | 模块解析、语义 IR 与显式包输出                       |
| 2    | TASK-25 至 27         | 既有语义迁移、差分验收与默认目标切换                 |
| 3    | TASK-28 至 33         | 数据契约、状态约束、路由、子机组合、时序与事件       |
| 4    | TASK-34 至 35         | 宿主服务映射与 Effect 入口，依赖 TASK-31 的子机组合  |
| 5    | TASK-36 至 37         | 结构工具边界与持久化可行性评估                       |
