# StateClause 与 XState v5 能力对照表

基线为 StateClause `e902c5b`，工作区声明 `^5.19.2`，[锁文件](../pnpm-lock.yaml)解析为 XState **5.19.2**。本表回答一个问题：从 `.sc` 出发，哪些行为能由编译器直接生成？

[Phase 0 的 v6 实验](adr/0006-checkout-generation.md) 使用手写 IR，未改变 v5 生成路径和本表的支持范围。

**支持**表示语法与生成器均有对应实现。**部分**表示只覆盖列出的形式。**缺口**表示没有专用声明。**宿主**表示由 TypeScript 实现或运行工具负责。状态描述当前边界，不代表优先级或完整测试覆盖。具体写法见[语法手册](dsl-syntax.md)。

## 状态与转移

| XState 能力              | 状态 | 当前映射和限制                                                                                                    | 核对入口                                                                                                                     |
| ------------------------ | ---- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| 原子态、复合态、初始子态 | 支持 | `state` 可嵌套，生成 `states` 与 `initial`。普通复合态只有一个子态时生成器可补初始态                              | `CompoundState`、`renderStateNode`                                                                                           |
| 并行态                   | 支持 | `parallel` 生成 `type: 'parallel'`，每个 region 对应一个子状态节点                                                | [并行结账](../apps/web/statecharts/checkout-parallel.sc)                                                                     |
| 终态                     | 支持 | `final` 生成 `type: 'final'`                                                                                      | [结账产物](../apps/web/src/generated/checkout-flow.machine.ts)                                                               |
| 完成转移与结果           | 缺口 | 复合态和并行态没有状态级 `onDone`，终态和机器没有 `output` 声明                                                   | `CompoundState`、`ParallelState`、`FinalState`                                                                               |
| 容器行为                 | 部分 | 普通 state 能声明 entry、exit、on、after 和 invoke，包括有子态时。机器根、parallel 和 region 不能直接声明这些行为 | `Machine`、`ParallelState`、`Region`                                                                                         |
| 事件转移与守卫候选       | 支持 | 同事件按声明顺序分组，可带守卫与多个动作                                                                          | `EventTransition`、[订单](../apps/web/statecharts/order-flow.sc)                                                             |
| 事件描述符               | 部分 | 引用已声明事件，缺少全通配、前缀通配及显式禁止转移                                                                | `EventTransition`                                                                                                            |
| 目标寻址                 | 部分 | 同级用名称，直接子态用相对路径，跨层可生成机器 ID 绝对路径。没有自定义节点 ID 或多目标数组                        | 生成器的 `qualifiedMap`                                                                                                      |
| 无目标转移、重入         | 缺口 | 必须指定目标，不能显式设置 `reenter`。自转移与无目标转移不能直接等同                                              | `DirectTransitionBody`                                                                                                       |
| 延迟转移                 | 部分 | after 接受 ms、s、m、h，按毫秒分组。无命名或动态 delays                                                           | [交通灯](../apps/web/statecharts/traffic-light.sc)、[定时器取消测试](../packages/statechart-compiler/tests/simulate.test.ts) |
| 无事件转移               | 缺口 | 没有 `always`。零毫秒 after 仍走定时器                                                                            | `Transition`                                                                                                                 |
| 历史状态                 | 缺口 | 无浅历史、深历史及历史回退目标                                                                                    | `StateNode`                                                                                                                  |

## 数据、守卫与动作

| XState 能力          | 状态 | 当前映射和限制                                                                            | 核对入口                               |
| -------------------- | ---- | ----------------------------------------------------------------------------------------- | -------------------------------------- |
| 类型与上下文         | 部分 | setup 声明 context、events，生成静态 context 对象。没有机器 input 或按 input 初始化的工厂 | 生成器的 `setup`、`renderDefaultValue` |
| 事件载荷             | 部分 | 生成事件联合类型，路径访问仍可生成 `(event as any).字段`，共享表达式不能保证按事件收窄    | `renderEventType`、生成器的 `rawPath`  |
| 参数化守卫、动作     | 支持 | 声明并传参，可生成引用与动态 params。具体实现由宿主通过 `.provide()` 提供                 | `renderGuardCall`、`renderActionCall`  |
| 守卫组合与状态判断   | 缺口 | 转移接受一个 GuardCall，未提供 XState 的 and、or、not、stateIn。规则表达式另有布尔运算    | `GuardCall`、`RuleExpr`                |
| 更新上下文、内部事件 | 缺口 | 无内建 assign、raise、cancel 声明。取相同的动作名不会生成内建动作                         | `ActionCall`                           |
| 消息与子 actor 管理  | 缺口 | 无 sendTo、sendParent、forwardTo、spawnChild、stopChild 声明                              | `ActionCall`                           |
| 动作编排与对外事件   | 缺口 | 无 enqueueActions、emit、log 专用语法及 emitted 类型声明                                  | `ActionDecl`、`ActionCall`             |
| 标签和元数据         | 缺口 | 无 tags、meta、description 声明                                                           | `StateNode`                            |

## Actor 与运行环境

| XState 能力              | 状态 | 当前映射和限制                                                                                | 核对入口                                                                       |
| ------------------------ | ---- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 调用 Promise actor       | 部分 | actors 生成 fromPromise 桩，invoke 参数映射到 actor input，同态可多次调用。需宿主实现实际工作 | [订单产物](../apps/web/src/generated/order-flow.machine.ts)、`renderActorStub` |
| 调用完成与失败           | 支持 | invoke 内的 onDone、onError 可带守卫与动作，分别读取 event.output、event.error                | `InvokeBranch`、`renderBranchList`                                             |
| 调用身份与快照           | 缺口 | 无显式 id、systemId、onSnapshot 或 children 类型声明                                          | `Invoke`                                                                       |
| 子机器复用               | 缺口 | 一个文件可声明多台机器，但 invoke 引用 ActorDecl，不能直接引用本机文件或同目录的另一台机器    | `Model`、`Invoke`                                                              |
| 其他 actor 逻辑          | 缺口 | 无 fromCallback、fromObservable、fromEventObservable、fromTransition 选择                     | `renderActorStub`                                                              |
| 启动、订阅、持久化、检查 | 宿主 | createActor、subscribe、快照保存与恢复、inspect 属运行环境。模拟时钟用于验证生成机器          | [轨迹测试](../packages/statechart-compiler/tests/simulate.test.ts)             |

## StateClause 扩展与验证边界

- [订单风控](../apps/web/statecharts/risk-order.sc)的 facts、ruleset、模式匹配由编译器实现。match 分支生成守卫，逐个候选求值，含模式绑定的动作参数还可能再次求值。不能假设一次事件只求值一次。
- [浏览器规则解释器](../packages/statechart-compiler/src/runtime/live-rules.ts)处理事实和规则。[规则差分测试](../packages/statechart-compiler/tests/rule-differential.test.ts)验证两端求值，[模拟时钟测试](../packages/statechart-compiler/tests/simulate.test.ts)验证生成机器的事件轨迹，两者覆盖范围不同。
- Effect 适配与工作区包生成属于项目集成议题，单独讨论，不计入 XState 原生能力。

## 维护方式

升级 XState 或修改[语法](../packages/statechart-compiler/src/language/statechart.langium)、[校验器](../packages/statechart-compiler/src/language/statechart-validator.ts)、[生成器](../packages/statechart-compiler/src/cli/generator.ts)时，同步复核相关行与基线。新增支持时附上可编译样例或生成结果，涉及时序、退出或取消时再链接运行轨迹断言。仅有提案或语法解析通过时保留原边界。

上游参考：[状态](https://stately.ai/docs/states)、[转移](https://stately.ai/docs/transitions)、[守卫](https://stately.ai/docs/guards)、[动作](https://stately.ai/docs/actions)、[调用](https://stately.ai/docs/invoke)、[持久化](https://stately.ai/docs/persistence)。在线文档随版本更新，遇到差异以锁定版本的类型声明和运行结果为准。
