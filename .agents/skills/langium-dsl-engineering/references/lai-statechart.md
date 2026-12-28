# Statechart 与 LAI 0.5.2

[本地副本](../../README.md#langium-ai-本地副本)保留四处 `langiumConfig` 修正，涉及 `lai` 的描述文件示例和 `lai-gen-descriptor` 的示例、路径检查与必填字段清单。临时副本改回上游写法 `langium_config` 时，CLI 报 `langiumConfig is required` 却以 `0` 退出。核对校验输出，避免仅凭退出码放行。

在仓库根执行以下复现。无需模型或密钥。

```sh
(cd packages/statechart-compiler && pnpm --silent dlx langium-ai@0.5.2 validate)
pnpm exec vp test run descriptor.test.ts
```

配置用严格 JSON（CLI 不接受尾逗号）。仓内描述文件通过官方 schema 校验，随后 CLI 把 `services.validators` 数组作为单个路径，报 `The "path" argument must be of type string. Received an instance of Array` 并以 `1` 退出。保留数组及语言信息。本地测试检查配置对应关系、服务工厂、逐个 validator、示例和文档路径，并验证错误路径失败。两项结果分别报告。

`lai init evals` 固定写入 `evals/utils.ts` 与 `evals/basic.eval.ts`，即使配置另一个目录也不能隔离。只在临时副本中重建，按需移植。手写的 `scoring.ts`、`statechart.eval.ts` 与 `run-evals.ts` 独立于模板，使用仓库离线 runner，不要求 LAI 的模型配置。不要用 `lai init --yes` 覆盖现有配置。

## 离线评测

完成工作区构建后，在仓库根运行以下命令。

```sh
pnpm exec vpx packages/statechart-compiler/evals/run-coverage.ts
pnpm exec vpx packages/statechart-compiler/evals/run-evals.ts --mode=reference --json
```

覆盖率只统计描述文件中没有错误的样例。官方分析器统计本地语法规则调用及隐藏注释，排除 fragment、入口 Model 和空白 WS。频次合并后计算熵、基尼系数和 Simpson 指数。领域特性按 AST 另行统计。样例数和覆盖范围见[覆盖脚本](../../../../packages/statechart-compiler/evals/run-coverage.ts)输出的 JSON 报告与[覆盖测试](../../../../packages/statechart-compiler/tests/coverage.test.ts)。[支付查询](../../../../examples/models/features/payment-check.sc)覆盖服务声明、Actor 业务失败、Actor 与 Action 的服务上限、延迟声明及两种命名计时。[付款通知](../../../../examples/models/features/receipt-notice.sc)覆盖内部事件声明、对外通知声明、`raise` 和 `emit`。[文档编辑器](../../../../examples/models/features/document-editor.sc)覆盖状态超时、浅深历史、无目标转移、显式重入和标签。[子机调用](../../../../examples/models/features/child/child-checkout.sc)覆盖主备别名、具名输入和子机输出。[支付路由](../../../../examples/models/features/payment-routing.sc)覆盖规则集和上下文路径两种选择值，以及复合态和并行态两种完成条件。分析器只在开发评测中加载，生产 MCP 是仓库自建的 stdio 服务。

评测分别报告解析、链接、静态检查、结构断言和规则行为。要求单机器，结构失败为零分。DoorLock 只检查 AST 中的初态、事件和计时转移，未模拟时钟，行为标为 not-evaluated 且行为分为 null。其余案例结构占 40%，规则断言占 60%，缺少必需断言不能通过。相似度只供参考。
