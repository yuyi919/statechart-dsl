# 架构与依赖方向

| 消费者                   | 公开入口与职责                                                                                                                        |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- |
| apps/vscode              | [桌面扩展](VSCODE.md)通过 IPC 启动独立的 @stateclause/compiler/lsp 服务，客户端只对本地 StateClause 文件提供语言服务。                |
| apps/server              | 使用 @stateclause/contract 和 @stateclause/shared 处理 HTTP 协议与纯工具。                                                            |
| apps/web                 | 同样消费协议与工具。构建时生成七个单机示例并构建纯版与 Effect 版结账示例包，运行时从 @stateclause/compiler/browser 加载编辑后的机器。 |
| @stateclause/npm-example | 从 [checkout](../examples/models/checkout) 生成，根入口导出 `implementCheckout`、`implementPaymentFlow` 和 `rulesCheckout`。          |
| @stateclause/compiler    | 根入口导出语言服务和生成器，另有 ./browser、./cli、./lsp、./mcp。命令为 statechart-cli、statechart-lsp、statechart-mcp。              |
| @stateclause/reasoner    | 独立的 Term、FactBase 与查询引擎，根入口提供证明和证据 API，不依赖编译器。                                                            |

Web 当前只展示事实种子，并未写入推理库。种子转 Term、版本管理和证据融合归宿主，长期桥接见 DRAFT-3。参见[术语](GLOSSARY.md)、[语义](SEMANTICS.md)和[任务图](TASKS.md)。

- Web 不引用 Server 源码。API 是运行时边界；Client 对未知响应做合同解码，Server 验证输入。健康检查和不存在的 API 路径不伪装成页面。
- Server 的 `createApp` 不启动监听；`server.ts` 管理端口、信号与静态目录。测试可用临时端口。构建包含应用及其运行时第三方依赖，Node 内置模块由 Node 提供。
- 每个 workspace 都有自己的 `tsconfig.json`。纯工具和推理内核不声明 DOM/Node 全局；Web 启用 DOM，工具配置仍可使用 Node 类型。Server 无 DOM。根项目负责全局工具和边界测试。新增包遵守同一约定。
- `packages/*` 统一用 `vite.config.ts` 的 `pack` 构建。默认 `unbundle: true` 保留模块结构，生成 ESM 和声明，`exports.enabled: true` 管理通用包公开出口。编译器手工声明分平台入口，配置为 `exports.enabled: false`。只有 `entry` 指定的入口公开，不把内部文件全暴露出去。应用从生成的 `dist` 消费，不配指向源码的替代导出。见 [ADR 0002](adr/0002-packed-shared-packages.md)。
- 开发时浏览器经 Vite dev proxy 请求 Server；生产默认同源。示例服务仅绑定本机，负责 Playground 静态资源和演示 API。

## 源码分层

新增、拆分或评审模块时，先用 [module-boundaries](../.agents/skills/module-boundaries/SKILL.md) 和[本仓调优](../.agents/module-boundaries/profile.md)确定谁作决定、谁能写入、外部调用方依赖什么。按能力组织源码，在能力内部区分纯运算、领域规则、用例和适配器。小模块可以只用一个文件。固定的打包入口和生成目录继续遵守[生成物约定](../CONTRIBUTING.md#生成物与手工资产)。

| 要改的行为               | 归属与检查方法                                                                                                                                                                                                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 规范化无业务含义的标签   | [normalizeLabel](../packages/shared/src/label.ts) 只处理字符串。`packages/shared` 不导入工作区领域包，类型也一样。HTTP 结构由 `packages/contract` 定义                                                                                                                               |
| 选择适用于某事件域的事实 | [factKeys](../packages/statechart-compiler/src/ir/fact-keys.ts) 依赖 IR 和事件域语义。即使 Live 和 AOT 都使用它，仍归编译器。用输入值直接验证，保持编译器可独立分发                                                                                                                  |
| 决定何时提交或回滚热更新 | [createVersionStore](../packages/statechart-compiler/src/runtime/rule-store.ts) 负责串行提交，持有可变历史，属于用例层。模拟编译失败，验证当前版本不变                                                                                                                               |
| 增加机器能力或变更传输   | [机器构建](../packages/statechart-compiler/src/runtime/machine/lower.ts) 接收绑定，[离线回放](../packages/statechart-compiler/src/runtime/machine/replay/fixture.ts) 提供记录器，[MCP 服务](../packages/statechart-compiler/src/mcp/server.ts) 处理传输。变更 stdio 不应触及机器裁决 |

编译器 `src/` 中，`language` 拥有语言规则，`ir` 依赖语言层，`v6` 生成器和 `runtime` 执行器共同消费前两层。离线回放依赖执行器，`browser.ts` 只汇集跨平台能力。Node 依赖限于 CLI、MCP 传输、LSP 启动、版本读取和 Node 入口。类型导入、动态导入和转出同样需要满足依赖方向。

- [目录检查](../tests/architecture/compiler/layout.ts)保留 `language/` 和 `runtime/` 当前的直接源码文件。新增补全过滤放到 `language/completion/`，新增机器观测放到 `runtime/machine/`，或扩展已有的单一责任文件。迁移时同步删去旧清单项。禁止靠置换文件名、扩大清单或新增杂物目录过关。
- [依赖检查](../tests/architecture/compiler/dependencies.ts)保留几处明确复用。`language/numeric` 和 `ir/error-guards` 只借用类型。[机器入口](../packages/statechart-compiler/src/runtime/machine/index.ts)转出公开的 Live 和回放契约，执行器内部不得回引这个入口。MCP 和离线评测通过 [replay 入口](../packages/statechart-compiler/src/runtime/machine/replay/index.ts)接入。机器核心复用 `v6/state` 的转移逻辑，`v6/rule-api` 按 `?raw` 读取规则模板。拆分时把共享语义归还给共同的内层模块，同步移除失效例外，保留公开入口。
- 运行[结构检查](../CONTRIBUTING.md#开发与验证)核对源码路径与静态可见的依赖。评审仍要追踪同层调用、别名、闭包写入和规则语义。例如判断版本保留策略是否在 MCP 处理器里又实现了一遍。测试无法替代这项判断。

[LSP 适配器](../packages/statechart-compiler/src/lsp/host-contracts.ts)位于宿主层，按连接和工作区文件夹管理[契约配置](VSCODE.md#按文件检查宿主契约)。它在发布时合并单机静态检查结果，保留模块诊断供快速修复使用。读取客户端设置和校验独立文本都在工作区写锁之外进行。编辑、关闭或切换配置后，先前请求的结果不能覆盖新版本。

## 动态机器与离线回放

编译器的根入口与 `./browser` 共享[动态机器 API](LIVE-MACHINE.md)。[机器核心](../packages/statechart-compiler/src/runtime/machine/lower.ts)对校验过的单机执行 `compileMachineIR`，复用 AOT 的目标解析和转移分组。表达式、匹配和规则执行复用 Live 求值器。宿主提供回调，XState v6 负责状态、事件队列、定时器和调用生命周期。浏览器包不引入 stdio 或 Node 内置模块。

[临时文档](../packages/statechart-compiler/src/language/workspace/temporary-document.ts)按 Langium 工作区串行执行创建、构建、读取和清理。相同工作区的调用共享队列，异常只影响当前请求。清理走 `DocumentBuilder.update`，一并移除文档、构建状态与索引。语言服务在工作区阶段完成后发布通知。连续写入会取消前一次构建，独立请求可等待已排队的替代构建。没有后继的取消和真实的构建错误都会结束尚未完成的等待并传递原因。单个请求取消只影响该请求。

[离线绑定](../packages/statechart-compiler/src/runtime/machine/replay/fixture.ts)为同一核心传入记录器、常量守卫与待决 Actor。进程内函数和 MCP 工具共享请求校验、虚拟时间与差异报告。规则断言读取本步发生的决策，保留转移前的上下文和短路顺序。[宿主准入](../packages/statechart-compiler/src/runtime/machine/replay/admission.ts)先检查声明，在同一份已校验的模型上执行可选的[协议场景](../packages/statechart-compiler/src/runtime/machine/replay/scenarios.ts)。只有通过后 Live 才读取真实绑定。版本 Store 只保管通过校验的编译结果，热替换时由应用停止旧 Actor 并启动新实例。

[情绪示例](../apps/web/src/emotion-playground/index.ts)在应用内管理 Actor 生命周期。[刺激与守卫](../apps/web/src/emotion-playground/stimulus.ts)是示例自己的领域规则。[会话](../apps/web/src/emotion-playground/session.ts)拥有机器与版本，界面消费快照和求值结果。卸载时同一信号取消监听、改写请求和当前 Actor。

## 控制面与动态集合

StateClause 采用路线 B（DRAFT-22）。`.sc` 编排阶段、权限、超时、取消与领域事件，并根据汇总值作有限分支决策。`sum`、`max`、`count`、`collect` 聚合声明的规则臂。动态实体表、按键更新、遍历和复杂聚合由 TypeScript / Effect 宿主管理，多实体事实与关系推理交给独立的 `@stateclause/reasoner`。

[固定七人版](../examples/packages/werewolf/README.md#重复量基线)的五台机器共 573 行，五类展开去重后涉及 240 行（41.9%），其中包括业务判断。[配置版](../examples/packages/werewolf-configurable/README.md)由宿主维护席位、轮麦顺序与计票，同一份编译后的模型能服务不同人数与职业配置。

动态数据集合、集合上的一阶聚合和动态子机集合均不作为 `.sc` 一等语法立项。这样可限制语言规模，保持各执行目标与规则证据一致，并为标量和有限 ADT 的静态分析保留边界。仅在产品定位改变时重议。

## 模块、生成与宿主绑定

按 [ADR 0005](adr/0005-module-binding.md)，CLI 与 LSP 把同目录直接包含的 `.sc` 视为一个模块。顶层类型、逻辑服务与机器共用命名空间，机器内部声明保持私有。浏览器与 MCP 处理独立文本时只看该文本。校验后的模型经[语义 IR](../packages/statechart-compiler/src/ir/lower.ts)交给 [v6 生成器](../packages/statechart-compiler/src/v6/emit.ts)。

- `generate` 与生成 API 只按校验后的 IR 生成 XState v6 TypeScript，Web 使用同一目标。[工作区](../pnpm-workspace.yaml)精确锁定 `xstate@6.0.0-beta.14`。宿主绑定见[迁移到 XState v6](../README.md#迁移到-xstate-v6)。
- [`emit-pkg`](EMIT-PKG.md) 校验整个模块。只有该命令生成独立包。根入口导出共享类型、构造器、各机的 `implement<Name>` 和有规则或事实时的 `rules<Name>`。生成器不自动注册工作区包。
- [`emit-pkg --effect`](EMIT-PKG.md#effect-与服务绑定) 增加 `./rules` 和 `./effect`。两个目标从同一 IR 生成具体配置，复用内部模块中的规则函数与构造器。根入口和 `./rules` 的 JavaScript 与声明文件均不依赖 Effect、适配器或宿主服务，`./rules` 也不依赖 XState。只有 Effect 绑定通过模块目录中的 `stateclause.module.json` 查找服务值，保留每个槽位和子机别名实际使用的依赖。
- Web 从 [基础示例](../examples/models/basics)、[调查游戏](../examples/models/fog-harbor)和[支付查询](../examples/models/features/payment-check.sc)生成单机代码与图示。[雾港回声](../examples/models/fog-harbor/fog-harbor.sc)在机器中保存证据并判定结局。调查和查询都运行预编译的 Actor，只有打开动态机器、主备支付或 Effect 支付时才需要加载浏览器编译器。[查询宿主](../apps/web/src/payment-check.ts)实现模拟 I/O 和计时参数，重试与取消由机器控制。
- [Effect 消费者](../examples/packages/effect-consumer)构建共享的主备支付绑定。Node 和 [Playground](../apps/web/src/effect-checkout.ts) 分别为同一份服务标识提供模拟响应。切换演示会关闭 Effect 作用域。
- [Agent Action Gate](../examples/README.md#回放-agent-工具门控) 从单文件模型生成 Actor。Node 入口通过 `simulateStatechartSource` 和 `testStatechartSource` 在进程内回放同一组输入，逐步核对规则、审批与熔断轨迹。
- [PatrolBot](../examples/packages/patrol-bot) 是独立的私有示例包。回放模块用生成的 Pure / Effect 机器和 `loadLiveMachine` 的动态机器执行巡检，逐步对照 Actor 和规则轨迹。读取模型与打印日志由 Node 入口负责。Web 不依赖该包。
- [七人狼人杀](../examples/packages/werewolf)用五台机器处理命令。主机通过 `emitted` 发布事实，Node 宿主追加私有事件流，公屏、单席和法官投影只读事件前缀。该示例独立于 Web。
- [结账示例包](EMIT-PKG.md#工作区结账示例)由 pnpm 的 `examples/packages/*` 匹配。Web 通过 `workspace:*` 消费根入口的 `dist` 制品。[Web 入口](../apps/web/src/main.ts)用 `?raw` 导入两份 DSL 供页面展示。[Web 宿主](../apps/web/src/checkout.ts)负责模拟扣款和响应取消信号。
- 宿主按机器提供所声明的动作、同步守卫、同步延迟和异步 Actor。工厂检查必填实现并返回绑定后的逻辑，宿主负责创建、启动和停止实例。显式 `reenter` 重新执行退出与进入逻辑。指向已激活的参数化状态时，普通转移保留局部输入，重入则须传入完整的新参数。每个 `match` 决策复用一次求值的结果。
- [机器输入](DSL-SYNTAX.md#机器输入上下文赋值与终态输出)参与 Actor 上下文初始化。v6 转移返回浅补丁，转移动作沿用旧上下文，目标态和终态输出使用新上下文。
- [状态输入与约束](DSL-SYNTAX.md#状态输入与-typestate-约束)分别描述局部参数和共享上下文的类型。IR 保留参数、初态与转移实参及 `where` 约束。校验器按进入路径检查参数和更新后的上下文。生成的快照可按激活状态窄化，局部参数不写入共享上下文。五类数据的边界见[术语表](GLOSSARY.md)。
- [纯路由与容器完成](DSL-SYNTAX.md#纯路由与容器完成)在 IR 中分别保留选择值与分支、容器完成边。生成器使用 v6 原生 `choice` 和 `onDone`。路由返回目标、可选的状态实参和上下文浅补丁，不入队动作。事件规则集与调用成功值的 `match` 均可入队动作。三类分支共用可选的 `if` 条件，只有按规则集分流时才复用其 `facts`，见 [ADR 0011](adr/0011-guarded-routing.md)。
- `invoke` 区分本机 Actor 的位置实参与[同目录子机](DSL-SYNTAX.md#同目录子机调用)的具名实参。校验器检查调用环、父机内的别名和子机输入输出。只有 `emit-pkg` 生成组合，确保父子机共用顶层名义类型的同一份声明。`children` 按别名接收已绑定逻辑，每次调用创建独立实例。单机生成选中任一调用子机的机器时，整批生成会在写入前报错。

## 内建容器与名义错误

按 [ADR 0007](adr/0007-builtin-adt-errors.md)，校验器、outline、浏览器和 IR 共用[规则有效返回类型](../packages/statechart-compiler/src/language/ruleset-result.ts)。默认或显式 `first` 的 `-> T fails E` 在 `RulesetIR.returnType` 中表示为 `Result<T, E>`。按 [ADR 0008](adr/0008-reserved-names.md)，声明校验统一使用 `builtinTypeArity`。顶层和机内类型均不能覆盖内建类型，包括 `Option` 和 `Result`。

v6 按需导出结构化的 `Option` 和 `Result`。独立包可互传载荷兼容的容器。名义错误以独立的 `error` 节点进入 IR，生成类型保留声明品牌。两包各自声明的 `Timeout` 即使装入容器也不能混用。公开契约引用的错误须放在模块顶层，别名、联合或嵌套容器都不能暴露机内私有错误。见[跨包类型测试](../scripts/effect-pkg/cross-package.mts.txt)。
