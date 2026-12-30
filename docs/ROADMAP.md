# StateClause 路线图

同目录模块、语义 IR 与显式独立包已交付。编译器和 Web 只生成 XState v6。[支付凭据](../examples/models/features/payment-receipt.sc)演示机器输入、输出和显式上下文赋值。[支付状态](../examples/models/features/payment-status.sc)演示状态参数与 Typestate 约束。[支付路由](../examples/models/features/payment-routing.sc)演示纯 `choice` 路由与容器完成（TASK-30）。[结账示例](EMIT-PKG.md#按别名绑定子机)演示同目录子机调用与按别名组合绑定（TASK-31）。[文档编辑器](../examples/models/features/document-editor.sc)演示状态超时、浅深历史、无目标转移、显式重入与标签（TASK-32）。[付款通知](../examples/models/features/receipt-notice.sc)演示公开事件、内部事件 `raise` 和对外通知 `emit`（TASK-33）。[支付查询](DSL-SYNTAX.md#操作契约与命名延迟)演示 Actor 业务失败、服务权限、宿主映射与命名延迟（TASK-34）。

[ADR 0006](adr/0006-checkout-generation.md) 记录 Phase 0 的实测结果。[扩展包](EMIT-PKG.md#effect-与服务绑定)通过同一 IR 分别生成两套绑定，共用名义类型、构造器和纯规则。各个子机别名独立推导服务需求。

[Backlog](../backlog/tasks/) 记录执行进度。[ADR 0005](adr/0005-module-binding.md) 定义模块与绑定边界，[讨论记录](discussions/2026-12-22-xstate-v6-effect.md) 保留备选方案和反例。

## 当前基线

- 基于 Langium 4.5 的编译器已支持命名类型校验、XState 6.0.0-beta.14 AOT 代码生成、Mermaid、CLI、LSP 和 MCP。现有语法见[手册](DSL-SYNTAX.md)，覆盖范围见 [XState 能力表](XSTATE-COVERAGE.md)。
- 规则层支持 [ADT、Newtype 和类型别名（含 Struct 与 Union）](DSL-SYNTAX.md#3-类型声明)、[内建 Option 和 Result、名义错误](adr/0007-builtin-adt-errors.md)、无环 `facts`、多策略 `ruleset` 和求值轨迹。浏览器入口 `@stateclause/compiler/browser` 保持零 eval，符号推理由 `@stateclause/reasoner` 提供。
- 按 [ADR 0015](adr/0015-single-target.md)，`always` 无事件转移是非目标（Non-Goal）。进入时立即分流用 `choice`，`after 0ms` 仍是定时器。
- [四层验证](../CONTRIBUTING.md#xstate-v6-四层验证)覆盖 DSL、纯数据、类型和 Actor。持续运行 AOT 与浏览器规则差分、模拟时钟轨迹、[隔离制品验收](adr/0002-packed-shared-packages.md)和跨平台生成文件漂移检查。

## 主线与验收条件

| 阶段             | Backlog              | 交付目标                                                                                    | 验收条件                                                                                                                             |
| ---------------- | -------------------- | ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 0 · 可行性       | TASK-21 及 21.1–21.5 | 用手写模块中间表示（IR）比较共享配置工厂和从同一 IR 分别生成两个目标                        | 隔离安装后验证根入口、`./rules`、`./effect` 的运行行为和类型正负例。ADR 记录选择。                                                   |
| 1 · 模块与制品   | TASK-22–24           | 建立同目录符号表和最小 IR，按 [ADR 0002](adr/0002-packed-shared-packages.md) 显式输出独立包 | `emit-pkg` 只消费 TASK-23 的最小 IR。重复生成无漂移，不覆盖宿主实现，保留单文件 CLI 与 Web 路径                                      |
| 2 · 迁移与切换   | TASK-25–27           | 迁移层级、并行、定时、调用和规则转移。每次 match 决策只求值一次                             | 现有样例、工具、真实轨迹和制品通过差分与全量验证后再切换默认目标，同步能力表、[架构](ARCHITECTURE.md)和 [README](../README.md)       |
| 3 · 建模扩展     | TASK-28–33           | 依次引入机器输入输出与赋值、状态参数与约束、纯 choice 与容器完成、子机组合、时序和内部事件  | 语法、静态诊断、图示与运行行为一致。[术语表](GLOSSARY.md)区分 Machine Input、Context、State Input、Typestate 和 Output               |
| 4 · Effect 接入  | TASK-34–35           | 通过 OperationContract 和宿主 Service 映射交付 Effect 入口                                  | 缺服务和混合运行时绑定可诊断，依赖推导深度有验证，取消释放资源。根入口和规则入口的 JS 与声明文件均不引入 Effect 或宿主服务           |
| 5 · 工具与可靠性 | TASK-36–37           | 核验结构导出，评估机器版本、快照恢复与 Durable 工作流                                       | 区分 DSL 诊断、纯数据验证、TypeScript 检查和真实 Actor 轨迹。按故障复现结果明确恢复保证                                              |
| 6 · 查询与失败   | TASK-41–46           | 统一嵌套模式、内建容器、名义错误和 first 的 fails 签名                                      | 核对订单校验的跨端行为、[独立包类型与宿主边界](../CONTRIBUTING.md#查询与失败的验收)及[事实导出限制](SEMANTICS.md#事实种子的表示范围) |

TASK-32 至 TASK-35 已实现控制流、事件方向、操作契约与双目标包。TASK-36 已用[结构投影与真实 Actor 对照](../CONTRIBUTING.md#读取结构投影)核验工具链。TASK-37 的[恢复实验](../experiments/xstate-v6/probes/README.md)复现了完成事件丢失、外部操作重复和跨版本重放偏差。生产持久化仍未开放。

**实验基线**：Phase 0 隔离锁定 `xstate@6.0.0-beta.14`、`@xstate/effect@1.0.0-beta.6`、`effect@4.2.1`。复测第 10 和 11 层的服务传播、[定时器饥饿](https://github.com/statelyai/xstate/issues/5890)、[三级取消](https://github.com/statelyai/xstate/issues/5867)和[子机快照竞态](https://github.com/statelyai/xstate/issues/5892)。在恢复测试通过前，不承诺异步子机跨重启恢复。

## 并行探索与维护

- TASK-15 已提供 [MCP 状态回放与轨迹断言](MCP.md)。TASK-13、14、16、17 的多模型评测、历史回归、示例检索和覆盖报告按需求推进。
- [草稿](../backlog/drafts/)中，DRAFT-1–3 探索规则组合、形式化验证和增量推理，DRAFT-4–5 探索独立推理语言和神经符号方向，DRAFT-6 保留证据索引和 Web 缓存维护项。
- 阶段切换、主线调整、验收条件变化或新 ADR 影响路线时更新本文。升级实验依赖时同步核对版本和能力表。具体任务勾选和排期统一在 Backlog 维护。
