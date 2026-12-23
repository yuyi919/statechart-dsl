# StateClause 示例索引

从仓库根目录运行 `pnpm install --frozen-lockfile` 和 `pnpm run dev`，然后打开下表中的 Playground 链接。只想验证语法时，运行 `pnpm run build:packages` 后用 CLI 检查模型。

```sh
node packages/statechart-compiler/dist/cli/main.mjs check examples/models/basics/traffic-light.sc
node packages/statechart-compiler/dist/cli/main.mjs check examples/models/checkout
```

## 交互示例

| 模型                                                                            | 可以观察的行为                   | Playground                              |
| ------------------------------------------------------------------------------- | -------------------------------- | --------------------------------------- |
| [交通灯](models/basics/traffic-light.sc)                                        | 定时与手动切换、紧急闪烁         | [运行](http://127.0.0.1:5173/#traffic)  |
| [并行结账](models/basics/checkout-parallel.sc)                                  | 支付与配送并行推进               | [运行](http://127.0.0.1:5173/#parallel) |
| [异步订单](models/basics/order-flow.sc)                                         | 调用、重试、超时与取消           | [运行](http://127.0.0.1:5173/#order)    |
| [订单风控](models/basics/risk-order.sc)                                         | 用规则结果和模式匹配分流         | [运行](http://127.0.0.1:5173/#risk)     |
| [情绪输入](models/basics/emotion-intake.sc)                                     | 聚合多条命中规则，动态更新规则   | [运行](http://127.0.0.1:5173/#emotion)  |
| [支付查询](models/features/payment-check.sc)                                    | 区分无值、业务拒绝和调用失败     | [运行](http://127.0.0.1:5173/#payment)  |
| [主备结账](models/checkout/checkout.sc)与[支付子机](models/checkout/payment.sc) | 审核订单，切换支付通道并保存凭据 | [运行](http://127.0.0.1:5173/#package)  |
| [雾港回声](models/fog-harbor/fog-harbor.sc)                                     | 调查、收集线索、解码与结局       | [运行](http://127.0.0.1:5173/#harbor)   |

## 语言特性

| 模型                                                    | 重点                            |
| ------------------------------------------------------- | ------------------------------- |
| [语法巡览](models/features/full-syntax-tour.sc)         | 类型声明、派生事实和规则策略    |
| [支付凭据](models/features/payment-receipt.sc)          | 机器输入、上下文赋值与终态输出  |
| [支付状态](models/features/payment-status.sc)           | 状态参数与上下文类型收窄        |
| [支付路由](models/features/payment-routing.sc)          | 瞬时选择、复合态与并行态完成    |
| [最小子机调用](models/features/child/child-checkout.sc) | 主备别名、调用失败后返回 `null` |
| [文档编辑器](models/features/document-editor.sc)        | 历史状态、重入、标签与超时      |
| [付款通知](models/features/receipt-notice.sc)           | 内部事件和对外通知              |
| [订单校验](models/features/order-check.sc)              | `Option`、`Result` 与命名错误   |

## 模块与生成物

CLI 将同目录的模型视为一个模块。最小子机示例和交互结账模块都声明了 `Checkout` 和 `PaymentFlow`，各自保存在独立目录。前者可以整段交给 MCP，后者展示跨文件绑定。

修改 [结账模块](models/checkout) 后运行 `pnpm exec vp run '@stateclause/web#build:checkout'`，生成 [工作区包](packages/npm-example)。生成文件由工具维护，详见[独立包指南](../docs/EMIT-PKG.md)。其他 Web 模型用 `pnpm exec vp run compile:statecharts` 重新生成。

[语言描述符](../packages/statechart-compiler/statechart.descriptor.yml)选取 15 份可独立校验的模型。编译器构建时把它们复制到 `dist/examples/models/`，并生成包内的 `dist/statechart.descriptor.yml`。语法细节见[语言手册](../docs/DSL-SYNTAX.md)。
