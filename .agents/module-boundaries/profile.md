# StateClause 的模块边界

这里保存[通用模板](../skills/module-boundaries/SKILL.md)在本仓的取舍。[目录、矩阵与入口](boundaries.config.json)和[存量登记](baseline.json)由本仓维护。更新模板只写 `.agents/skills/module-boundaries/` 与锁文件，遵循[升级流程](../skills/README.md#检查与更新-workflow-skills)。

## 先辨认领域

编译器是通用领域项目。替换所有示例、宿主和传输，语言的绑定、事件域、执行顺序和错误位置仍要成立。它们是编译器自己的领域规则。`factKeys` 同时服务 AOT 与 Live，仍归 `ir/`。仅与状态图无关、能独立定义输入和反例的纯运算才有资格进入 `packages/shared`。

[情绪示例](../../examples/models/basics/emotion-intake.sc)是领域专用能力。删掉它时，情绪触发阈值、刺激预设、宿主守卫和改写提示应随示例消失。公共机器运行时不能知道 `STIMULUS`、`validProfile` 或 `EmotionTrigger`。先按具体能力聚合，再在能力内区分纯函数、编排和适配，禁止把全仓拆成四个技术层目录。

## 归属与变化轴

| 能力                               | 可写入、可依赖的内容                                                                                                                  | 应当独立的变化                                                                                            |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `language/` 与 `ir/`               | 语言拥有符号、类型与校验，IR 拥有语义投影。内建谓词的名字与签名归 `language/builtin-predicates/registry.ts`，校验器和名字解析分别消费 | 加一个谓词不让注册数据反向依赖校验器。Langium 服务在 `statechart-module.ts` 装配                          |
| `v6/` 与 `runtime/`                | AOT 发射与动态执行消费语言和 IR。`runtime/contracts/` 描述宿主要求，`rule-store.ts` 串行提交已验证版本                                | 同一语义变更用差分验证。改版本保留策略不动发射器                                                          |
| `runtime/machine/`                 | `index.ts` 汇集公开契约，`live.ts` 绑定真实宿主，`lower.ts` 构造机器。`replay/index.ts` 是进程内回放与夹具的入口                      | MCP 只接协议。更换 stdio 不改回放、XState 构造或规则裁决                                                  |
| `apps/web/src/emotion-playground/` | `stimulus.ts` 定义刺激输入、事件和反馈。`session.ts` 管版本、Actor、订阅与回收。`index.ts` 连接会话、视图和改写接口                   | 面板不引用会话。拒绝候选时旧 Actor 和定时器继续运行。替换、回滚或卸载时停止旧实例，迟到的请求不得写入页面 |

编译器路径相对 `packages/statechart-compiler/src/`。完整允许列表以配置为准。`host` 只包含 Node 入口、CLI、MCP、LSP 启动、版本读取和评测。`browser.ts` 不得引入这些模块。跨包仍按[工作区规则](../../docs/ARCHITECTURE.md#源码分层)使用公开出口。

## 粗筛与独立复核

在根目录执行，常规开发用仓库锁定的 Node 版本。

```sh
node .agents/skills/module-boundaries/scripts/audit-boundaries.mjs --config .agents/module-boundaries/boundaries.config.json --json --check
pnpm exec vp test run tests/architecture tests/workspace.test.ts
pnpm exec vp test run packages/statechart-compiler/tests/live-machine-differential.test.ts apps/web/tests/emotion-playground.test.ts
```

- `pnpm exec vp run audit:boundaries` 是同一检查的文本入口，`pnpm run verify` 会在 Vitest 创建临时消费者前运行。单独粗筛避开并发测试。新增工作区或手写源码根时同步更新 `roots`。
- 扫描应用和包的手写 TS 源码、测试、编译器评测、示例宿主与根测试。跳过生成目录、结账生成包、声明和构建产物。分层矩阵覆盖编译器、评测和 Web。包名、生成文件、`?raw`、动态加载及未解析项要结合工作区、AST、构建和制品测试复核。零候选不保证没有遗漏。
- 采用模板默认触发线，不启用小仓特例。新增软线候选须提供共同变更理由、反例和独立测试，或切片。审查基线调整，禁止将报告批量转成豁免。超 1000 行的生产文件禁止追加职责。迁出后收紧预算，`language/` 与 `runtime/` 同步删减[精确文件清单](../../tests/architecture/compiler/layout.ts)。
- [编译器 AST 门禁](../../tests/architecture/compiler/dependencies.ts)共用矩阵和路径例外，另查 Node、XState、动态导入、转出和 `?raw` 模板。`language/numeric` 与 `ir/error-guards` 的借用仅限显式类型导入。`runtime/machine/lower` 只向 `v6/state` 借用目标解析、转移分组和默认值。不得扩大到整个目标目录。
- 获准委派时，在隔离副本请中等推理强度的只读子代理先追成功与失败路径，再核对报告中的漏报、误报、入口和旧例外。主审复现并记录裁决。看不到完整依赖时明确范围，不能只报文件计数。若结构调整导致 AOT 与 Live 分歧、制品引入 Node 或旧 Actor 仍触发动作，先撤回相关拆分，保留回归用例。
