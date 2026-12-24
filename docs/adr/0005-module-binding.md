# ADR 0005 · 模块编译与机器绑定边界

状态 `Accepted`

生成目标统一为 XState 6.0.0-beta.14。已交付同目录模块、语义 IR、按机器绑定及独立包中的[子机组合](../EMIT-PKG.md#按别名绑定子机)。通过 [emit-pkg --effect](../EMIT-PKG.md#effect-与服务绑定) 显式启用服务映射及双目标生成。

## 背景与约束

[讨论记录](../discussions/2026-12-22-xstate-v6-effect.md)中的父子机需要共享类型、隔离同名实现、传播服务依赖，并能在未安装 Effect 的项目中使用纯入口。保留现有单文件 CLI 与 Web 工作流。

## 候选与取舍

选择按机器组合绑定。模块级总工厂便于一次装配，但增加局部测试和替换成本，暂缓。Checkout 实验优先采用共享配置工厂，以同一语义 IR 分别生成两个目标作为备选。两者须通过相同的公开类型与行为测试。

## 决策与非目标

- **Module** 对应同目录 .sc 文件集合。顶层 data、newtype、type 与 Machine 共用命名空间，无隐式遮蔽，默认公开。跨机 invoke 构成有向无环图。首版不跨目录。显式 emit-pkg 才输出独立包，遵循 [ADR 0002](0002-packed-shared-packages.md)。
- **子机组合** 使用 `invoke primary: PaymentFlow(orderId: ctx.id)`。父机内同一别名只能绑定一种子机，允许多处复用。不同别名可以独立绑定同一子机。单机输出会分别声明 `unique symbol`，导致同名 `newtype` 无法互传。因此只在独立包中生成组合，父子机共用顶层名义类型。验证见[跨文件消费者测试](../../packages/statechart-compiler/tests/child-actor.test.ts)。
- **Machine** 描述未绑定行为。公开定义只能提供不可执行的描述或构建器，禁止导出带占位实现的可运行机器。根入口 implement<Name> 和 ./effect 的 implement<Name>Effect 返回已绑定逻辑，运行实例由宿主或 invoke 创建。
- **Implementation** 只要求本机必填槽位和 children 中按调用别名提供的已绑定子机逻辑。保留具体泛型，首版父子使用同一目标。Guard 和 Delay 同步纯计算。Action 返回 void 或后台 Effect<void, never, R>。需要等待或处理业务失败的工作使用 Actor，其 OperationContract 记录 input、success、failure、requirements。纯目标 Promise 拒绝值为 unknown，Effect 目标保留 Cause 并区分失败、缺陷和中断。
- **Service** 在模型中使用逻辑名，绑定表显式映射宿主模块、导出及值身份。生成 Effect 目标缺失映射时报错，禁止伪造 Service。仅 ./effect 可依赖 Effect 生态和宿主服务，根入口与 ./rules 的 JS 和 DTS 都遵守隔离。仅 Effect 目标拒绝超过实测安全推导深度的依赖链。
- 最小 IR 保留领域语义。事件 match 允许动作、单次决策单次求值，choice 纯路由。浏览器保留零 eval 边界。
- **[机器与状态数据](../GLOSSARY.md)** 由两个生命周期管理。机器输入用于初始化共享上下文，顶层终态提供机器输出。状态输入只在本次激活期间有效。普通自转移和子态指向已激活参数化祖先的转移保留输入，禁止重新传参，也不重跑目标的退出、进入或调用。`where` 只窄化共享上下文字段，更新由转移显式赋值。见[进入规则](../DSL-SYNTAX.md#状态输入与-typestate-约束)。

## 双目标包的实现

[Phase 0](0006-checkout-generation.md) 的共享配置工厂适用于当时的 Checkout 切片。完整 DSL 的动作需要为 Effect 注册具名实现并传入 self，处理失败时也需保留与纯目标不同的类型。编译器共用同一套 IR、状态树遍历及转移生成函数，分别生成两套带具体类型的配置与绑定。构造器、名义类型和纯规则在同一内部模块中定义，两个入口引用同一份值。这个选择使两种配置都能由对应的 setup API 直接检查，代价是两份状态树代码。

每个操作的 requires 是该槽可访问的业务服务上限。运行时只要求实现实际使用的服务。适配器负责 Scope 与 ActorScope。编译器把嵌套调用限制在十条 invoke 边以内，包括末端的 Effect 操作。此限制只在生成 Effect 包时生效。

## 可重复证据

历史对照基线为 `c2e88da`。当前按[四层验证](../../CONTRIBUTING.md#xstate-v6-四层验证)复测工作区、独立安装与真实 Actor。Phase 0 的独立命令、版本及双方案对照见 [ADR 0006](0006-checkout-generation.md)。上游 beta 的 JSON CLI 不能替代函数式机器的运行测试。

## 回滚与复查条件

切换条件是隔离验收和现有样例差分通过。[ADR 0015](0015-single-target.md) 取代原有回退条款。恢复旧绑定须整体回退版本，迁移方式见 [README](../../README.md#迁移到-xstate-v6)。升级预发布依赖时重测类型深度、取消、时钟和序列化边界。任一目标泄漏宿主依赖或丢失类型约束时停止切换，保留最小复现并复审本决策。
