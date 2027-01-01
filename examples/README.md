# StateClause 示例索引

从仓库根目录运行 `pnpm install --frozen-lockfile` 和 `pnpm run dev`，然后打开下表中的 Playground 链接。只想验证语法时，运行 `pnpm run build:packages` 后用 CLI 检查模型。

```sh
node packages/statechart-compiler/dist/cli/main.mjs check examples/models/basics/traffic-light.sc
node packages/statechart-compiler/dist/cli/main.mjs check examples/models/checkout
```

## 交互示例

| 模型                                                                            | 可以观察的行为                               | Playground                              |
| ------------------------------------------------------------------------------- | -------------------------------------------- | --------------------------------------- |
| [交通灯](models/basics/traffic-light.sc)                                        | 定时与手动切换、紧急闪烁                     | [运行](http://127.0.0.1:5173/#traffic)  |
| [并行结账](models/basics/checkout-parallel.sc)                                  | 支付与配送并行推进                           | [运行](http://127.0.0.1:5173/#parallel) |
| [异步订单](models/basics/order-flow.sc)                                         | 显式重入与有限重试、审批超时和取消           | [运行](http://127.0.0.1:5173/#order)    |
| [订单风控](models/basics/risk-order.sc)                                         | 从输入读取风险预设，决定收款、复核或拒绝     | [运行](http://127.0.0.1:5173/#risk)     |
| [情绪输入](models/basics/emotion-intake.sc)                                     | 在线改写规则、状态迁移和宿主动作             | [运行](http://127.0.0.1:5173/#emotion)  |
| [支付查询](models/features/payment-check.sc)                                    | 区分无值、业务拒绝和调用失败                 | [运行](http://127.0.0.1:5173/#payment)  |
| [主备结账](models/checkout/checkout.sc)与[支付子机](models/checkout/payment.sc) | 审核订单，切换支付通道并保存凭据             | [运行](http://127.0.0.1:5173/#package)  |
| [Effect 结账](models/effect-checkout/checkout.sc)                               | 在 Effect 中运行主备支付子机，观察拒付与取消 | [运行](http://127.0.0.1:5173/#effect)   |
| [雾港回声](models/fog-harbor/fog-harbor.sc)                                     | 调查、收集线索、解码与结局                   | [运行](http://127.0.0.1:5173/#harbor)   |

### 试跑两条订单路径

- **异步订单**。选「首次断网，重试成功」并提交 500，观察 `retryCount` 从 0 变为 1，第二次调用进入 `paid`。换成「持续断网」后重新提交，第三次调用失败即进入 `failed`。只模拟扣款请求发出前的故障。业务拒绝的处理见[支付查询](models/features/payment-check.sc)。
- **订单风控**。提交默认订单，直接用 `PAID` 确认收款。切到 `RiskLevel.Medium` 后提交，先用 `APPROVE` 通过复核，再用 `PAID`。切到 `RiskLevel.High(92)` 后提交会直接拒绝。等候复核或收款时可用 `CANCEL` 取消。

## 热替换情绪状态机

运行 `pnpm run dev`，打开 [EmotionIntake](http://127.0.0.1:5173/#emotion)。[页面](../apps/web/src/emotion-playground/index.ts)把[模型](models/basics/emotion-intake.sc)交给 `createLiveMachineStore`，再由 `createActor` 执行当前版本。页面显式绑定了[宿主守卫](../apps/web/src/emotion-playground/stimulus.ts) `validProfile`，覆盖模型里的同名默认实现。修改刺激阈值或转移可以直接观察动态源码的效果。

1. 初始刺激是强度 85 的侮辱。观察 `defensive` 和 `recordTrigger("intense_hostility")`。点「冷却」，把信任改为 101，再评估。`validProfile` 拒绝该值，状态保持 `baseline`。把信任恢复为 25。
2. 在编辑器中把 `event.intensity >= 70` 改为 `event.intensity >= 90` 并热替换。同样的刺激现在进入 `calm`。点「一键回滚」恢复初始策略。
3. 只把 `state baseline` 中的 `=> defensive / recordTrigger(reason)` 改为 `=> warm / recordPeak(42)`。热替换后规则仍返回 `Hostility`，状态变为 `warm`，动作显示 `recordPeak(42)`。
4. 将编辑器内容替换成一行注释并提交。宿主契约拒绝该版本。冷却后再次评估仍进入 `warm`，回滚后恢复 `defensive`。切换示例或重置会停止当前 Actor。

## 回放 Agent 工具门控

安装工作区依赖后，在根目录运行 `pnpm run example:gate`。命令从 [Agent Action Gate 模型](models/agent-action-gate/agent-action-gate.sc) 生成 XState Actor，执行严格类型检查，再用同一组[输入与预期](packages/agent-action-gate/src/replay.ts)对照 Actor、`simulateStatechartSource` 和 `testStatechartSource`。动作只记名和请求 ID，全程离线、无真实工具调用。构建后用 `node examples/packages/agent-action-gate/run.mjs --json` 导出审计记录和反例。

`route(event: REQUEST)` 只放行 `preview`，`apply` 必须等到同一 ID 的审批，其他工具或空 ID 一律拦截。试读三段轨迹。

| 步骤  | 应当观察到的结果                                                                                                                                                |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1–5   | `apply` 进入 Pending。错 ID 和插入的请求都被拦截，正确审批只执行一次 `applyChange`。把第 2 步写成已放行，`testStatechartSource` 在该步报告 `assertion-failed`。 |
| 6–15  | 两次执行失败之间穿插拒绝、审批超时和迟到回执。它们都不能重置失败计数。第二次失败依次记录 `recordFailure`、`trip` 并进入 Cooling。                               |
| 16–23 | 冷却 4,999 毫秒时仍拒绝请求，再过 1 毫秒恢复 Ready。下一次成功执行会清零失败计数。                                                                              |

**信任边界**　Agent 只提议工具名。宿主生成不复用的 ID，固定对应的请求内容，验证审批与结果的来源并控制时间。不要直接转发 Agent 自报的审批、执行结果或其他字段。审批 30 秒过期，运行中的操作由宿主负责回报结果。[进程内回放](../docs/LIVE-MACHINE.md)还会把第一步的 `route` 期望改成 `allow`，即使状态和动作一致也能报告规则差异。生成的 Actor 另验 `context.failures` 和动作实参。

## 回放 PatrolBot 双点巡检

安装依赖后，在仓库根运行 `pnpm run example:patrol`。命令从[巡检模型](models/patrol-bot/patrol-bot.sc)生成 Pure 和 Effect 两个入口，用[同一组传感器响应](packages/patrol-bot/src/replay.ts)分别驱动生成的机器与 `loadLiveMachine` 返回的机器，逐步对照 `createActor`、`createEffectActor` 和规则求值结果。需要 JSON 时，构建后运行 `node --disallow-code-generation-from-strings examples/packages/patrol-bot/run.mjs --json`。

先看 `complete`。设备在线且未锁定时才可启动。每次探测在启动时扣 1 点，取消不返还。只剩 1 点时，动作掩码 `mask` 只允许返航。

| 步骤       | 启动 | A(0)         | A(0) | B(5)         | 返航 |
| ---------- | ---- | ------------ | ---- | ------------ | ---- |
| 能量       | 4    | 3            | 2    | 1            | 0    |
| 已完成点数 | 0    | 1            | 1    | 2            | 2    |
| 新增命中   | —    | `progress#0` | —    | `progress#1` | —    |

`count` 统计已有读数的点。只保存每个点第一次落在闭区间 [0, 100] 的数值，零和小数都有效。相邻两步的进度差 `delta` 等于新增 `ruleId` 的数量。试读 `reverse`，先探测 B 再探测 A，新命中的 A 会排在 B **前面**，因此要比较 ID 集合。

再看 `missing` 和 `boundaries`。`Reading.value?: number | undefined` 允许省略键或显式传入 `undefined`。回放用两个独立标记保留这一区别，避免 JSON 序列化丢键。B 缺读数时仍可带着 1 点进度返航。`early` 在 A 已完成后收到越界值，保留原读数并提前返航。`failures` 区分业务拒绝与调用失败。`cancel` 在下一次探测开始后才释放上一次的成功或失败响应，检查它们不会改变当前探测。

## 回放七人狼人杀

用 `pnpm run example:werewolf-configurable` 对照[配置版](packages/werewolf-configurable/README.md)。双方都能从事件重放。配置版将动态座位和计票移到 TypeScript 宿主。

从仓库根运行 `pnpm run example:werewolf`，观察[法官主机](models/werewolf/werewolf-game.sc)如何调用四台短命子机处理夜间行动、发言、投票和死亡结算。Pure 和 Effect 入口会核对同一局的事件流。运行 `node examples/packages/werewolf/demo.mjs --seq 4 --seat 3` 查看第一夜预言家的私有查验，省略 `--seat 3` 对比同一时刻的公屏。封票规则、审计证据及样板量见[示例包](packages/werewolf/README.md)。

## 观察按需打包

运行 `pnpm run example:bundles`，对比[五个独立入口](bundles/README.md)与已提交基线的 JS 和 gzip 字节数。可在 `examples/bundles/dist/` 查看本次产物。

## 在 Node 中运行 Effect 结账

安装工作区依赖后，从仓库根运行 `pnpm run example:effect`。命令会构建编译器和[宿主服务](packages/effect-services/src/index.ts)，从[结账与查询模型](models/effect-checkout)重新生成并构建[三入口包](packages/effect-example)，检查类型并运行 [Node 消费者](packages/effect-consumer/src/checkout.ts)。所有支付都在本地模拟。

依次观察主通道付款、拒付进入 `onError`、`catchTag` 恢复、切换至备用通道以及取消。最后两次查询都进入 `onDone`，输出分别为查无记录的 `Result.Ok(Option.None)` 和业务错误 `Result.Err(Timeout)`。服务映射和生成物维护见[工作区 Effect 结账](../docs/EMIT-PKG.md#工作区-effect-结账)。

## 语言特性

| 模型                                                    | 重点                                                        |
| ------------------------------------------------------- | ----------------------------------------------------------- |
| [语法巡览](models/features/full-syntax-tour.sc)         | 类型声明、派生事实、同一组条件的加权与计数                  |
| [支付凭据](models/features/payment-receipt.sc)          | 机器输入、上下文赋值与终态输出                              |
| [包裹入柜](models/features/parcel-locker.sc)            | `toBe` 判等、复用谓词与宿主守卫短路                         |
| [单一业务输入](models/features/rule-inputs.sc)          | 同一政策用于守卫、事件分流与进入分流，推断 ADT 并收集原因   |
| [事件输入域](models/features/rule-event-domains.sc)     | 比较提交、重试与取消时的事实投影和跳过报告                  |
| [票据审核](models/features/pattern-if.sc)               | `is` 与 `match` 用 `if` 过滤票号，状态用 `where` 约束入态值 |
| [退款审核](models/features/guard-defaults.sc)           | 纯谓词限定金额范围，宿主可覆盖默认免审策略                  |
| [费用审核](models/features/expense-review.sc)           | 短路检查凭证，再用布尔规则决定是否转人工审核                |
| [库存预留](models/features/stock-reservation.sc)        | 直接匹配调用结果，按分支条件接受部分库存                    |
| [支付状态](models/features/payment-status.sc)           | 状态参数与上下文类型收窄                                    |
| [支付路由](models/features/payment-routing.sc)          | 瞬时选择、复合态与并行态完成                                |
| [最小子机调用](models/features/child/child-checkout.sc) | 主备别名、调用失败后返回 `null`                             |
| [文档编辑器](models/features/document-editor.sc)        | 历史状态、重入、标签与超时                                  |
| [付款通知](models/features/receipt-notice.sc)           | 内部事件和对外通知                                          |
| [订单校验](models/features/order-check.sc)              | `Option`、`Result` 与命名错误                               |

运行 `pnpm exec vp test run packages/statechart-compiler/tests/guides.test.ts -t ParcelLocker` 可验证包裹入柜的五种情况。未封箱或尺寸不合格时，宿主不会收到空柜查询。

## 模块与生成物

CLI 将同目录的模型视为一个模块。最小子机示例和交互结账模块都声明了 `Checkout` 和 `PaymentFlow`，各自保存在独立目录。前者可以整段交给 MCP，后者展示跨文件绑定。

修改 [结账模块](models/checkout) 后运行 `pnpm exec vp run '@stateclause/web#build:checkout'`，生成 [工作区包](packages/npm-example)。生成文件由工具维护，详见[独立包指南](../docs/EMIT-PKG.md)。其他 Web 模型用 `pnpm exec vp run compile:statecharts` 重新生成。

[语言描述符](../packages/statechart-compiler/statechart.descriptor.yml)选取 17 份可独立校验的模型。编译器构建时把它们复制到 `dist/examples/models/`，并生成包内的 `dist/statechart.descriptor.yml`。语法细节见[语言手册](../docs/DSL-SYNTAX.md)。
