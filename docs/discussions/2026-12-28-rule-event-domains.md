# TASK-112 · 哪些规则真正需要事件

供 [ADR 0022 草案](../adr/0022-rule-event-domains.md) 联合评审。基线 `26508a2`。下表给出候选域。尚未改动模型、编译器或公开 API。

## 清点与迁移

对 `git ls-files '*.sc'` 的 42 份文件逐机解析，按文件、机器、声明区分同名项。遍历 `CallOrPathValue`，排除调用和被模式绑定遮蔽的根名。按 [facts 依赖图](../../packages/statechart-compiler/src/language/facts-utils.ts)拓扑传播事件依赖，再独立核对规则引用和选择器分支。

| 规则体如何使用事件     | 张数 | 建议                                                       |
| ---------------------- | ---: | ---------------------------------------------------------- |
| 只直接读事件           |   12 | 声明事件域                                                 |
| 既直接读又依赖事件事实 |   10 | 声明事件域，校验事实域                                     |
| 只经事实读取           |    3 | 同上。对应 `arousalDelta`、`tags`、`FullSyntaxTour.labels` |
| 只因同机预计算而受影响 |    1 | `recoveryAllowed` 保持无参                                 |
| 其余                   |   26 | 保持无参                                                   |

原先的 26 张是影响范围。实际要为 **25 / 52 张表**声明事件域。12 张有规则调用，共 12 处事件 `match`、9 处守卫。另 13 张没有机内调用，不能用调用点反推。55 条事实中 9 条直接读事件，另有 1 条经依赖传播。下表省略类型前缀 `event.`，逗号表示候选事件的联合。

| 模型                                                                    | 规则                                                        | 候选域                            | 同域事实与迁移要点                                                                    |
| ----------------------------------------------------------------------- | ----------------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------- |
| [EmotionIntakeEngine](../../examples/models/basics/emotion-intake.sc)   | `arousalDelta`、`peakIntensity`、`tags`、`evaluateTrigger`  | STIMULUS                          | `isHostile`、`isIntense`、`isPositive` 及间接依赖的 `escalated`。信任和疲劳留在公共块 |
| [RiskOrderFlow](../../examples/models/basics/risk-order.sc)             | `evaluateOrder`                                             | SUBMIT                            | 即使较早的规则臂只看上下文，域仍约束整表                                              |
| [ExpenseReview](../../examples/models/features/expense-review.sc)       | `needsReview`                                               | SUBMIT                            | `overLimit`。RETRY 走宿主守卫                                                         |
| [FullSyntaxTour](../../examples/models/features/full-syntax-tour.sc)    | `severityScore`、`count`、`peakScore`、`labels`、`classify` | PING                              | 只有 `shouldEscalate` 移入事件块。其余三条事实留在公共块                              |
| 同上                                                                    | `scoreDelta`                                                | PING, RESET                       | 保留 RESET 的独立业务结果                                                             |
| 同上                                                                    | `recoveryAllowed`                                           | 无                                | `after 10s` 到达时不能要求 PING                                                       |
| [StockReservation](../../examples/models/features/stock-reservation.sc) | `offer`                                                     | ACCEPT                            | `positive` 只供外层 `match` 的 `where`，不能因表体没读就删掉                          |
| [FogHarbor](../../examples/models/fog-harbor/fog-harbor.sc)             | `decode`                                                    | TUNE                              | `Result.Err` 是成功求值得到的业务值，域错误不占用 `fails`                             |
| [Table](../../examples/models/werewolf-configurable/table.sc)           | `verdict`                                                   | REPORT                            | 校验 `census` 的必填成员，审计投影也以 REPORT 调用                                    |
| [WerewolfGame](../../examples/models/werewolf/werewolf-game.sc)         | `today`                                                     | NIGHT, SPEAK, PASS, TIMEOUT, VOTE | 五个调用点。FIRE、HOLSTER 虽都有 day，也不能据此扩域                                  |
| 同上                                                                    | `authorizedHunter`                                          | FIRE, HOLSTER                     | PUBLISH、ADVANCE 是内部事件，不并入此域                                               |
| [Fulfillment](../../skills/stateclause/examples/fulfillment.sc)         | `canResume`                                                 | RESUME                            | 保留历史恢复路径                                                                      |
| [OfferDesk](../../skills/stateclause/examples/offer-desk.sc)            | `incoming`                                                  | FILE                              | `memo?` 仍须在 `where` 中证明是字符串                                                 |
| [Speed](../../skills/stateclause/examples/speed.sc)                     | `speed`                                                     | SAMPLE                            | `delta` 先于规则臂计算                                                                |
| [Triage](../../skills/stateclause/examples/triage.sc)                   | `points`、`count`、`peak`、`labels`、`route`                | REPORT                            | `high` 与 `urgent` 仍按依赖排序。未命中 `max` 的 0 与跳过分开                         |

迁移时保留原臂序和显式兜底。若 `needsReview` 等表的外部调用方有意用其他标签取得 `false`、`null` 或 `Option.None`，须核实后显式扩域，并重新检查每个事实的适用范围。不能从首个 `event.type` 比较自动推定接口。

## 三组运行对照

用 `statechart-cli eval <文件> -i '<输入>' --json` 和浏览器入口 `evalStatechartSource` 对照。以下是现行结果，最后一列是提案。

| 输入                                                               | 当前实测                                            | 建议                                           |
| ------------------------------------------------------------------ | --------------------------------------------------- | ---------------------------------------------- |
| Table 单表 `-r verdict`，完整 REPORT，狼 0、神 2、民 1，无猎人待命 | 好人胜，`verdict#2`                                 | 保留                                           |
| 同一上下文，合法 VOTE，随后给它额外附上上述 census                 | 先是 `Night`（#5），后是好人胜（#2）                | 单表两次均拒绝。批量只记跳过，期望 REPORT      |
| REPORT 缺 census，或只给 `{ wolves: 0 }`                           | 先是 `Night`，后是好人胜                            | 两次均为载荷错误，不能只看标签                 |
| FullSyntaxTour，原警报等级 20，RESET                               | `scoreDelta#1` 得到 −20                             | 保留该表与 `recoveryAllowed`，跳过五张 PING 表 |
| 相同 RESET 多带 `score: 90, meta: { label: "extra" }`              | `classify#0` 错把多余键当成 PING 载荷               | 不激活 PING 表或其事件事实                     |
| Emotion 首个预设，trust 25、fatigue 70、Harsh(75)，insult 85       | 增量 70、峰值 85、`evaluateTrigger#1`               | 四表共享同一份事实快照                         |
| 保持上述上下文，改传 COOL_DOWN                                     | 增量 30、峰值 10，仍有 `Calm` 与 7 条触发器推理种子 | 四表全跳过，清空旧指标、轨迹与种子             |

对 Table 再用 `emit-pkg --effect` 生成 `./rules`，直接用 JS 调用 `evalRule_verdictWithTrace` 复现相同五个结果。现行 `tsc --strict` 拒绝两种坏 REPORT，却接受两种 VOTE 变量。将实验入参改为 `Extract<原事件联合, { type: "REPORT" }>`，只剩完整 REPORT 能通过。这个类型约束不能代替对 JSON 或 JS 输入的检查。

**两版狼人杀的同名表需要不同签名。** [配置版复盘](../../examples/packages/werewolf-configurable/src/views.ts)给 `Table.verdict` 传真实 REPORT。[七人版复盘](../../examples/packages/werewolf/src/audit.ts)给 `DeathResolution.verdict`、`legalMove`、`priority` 和 `accountedFor` 都填了占位事件 `xstate.init`，四表只需要上下文。不能按规则名合并输入域，也不应把初始化标签开放为公开事件。

在临时副本中去掉这四处占位，运行[双入口演示](../../examples/packages/werewolf/demo.mjs)的 `--judge` 模式。Pure 和 Effect 日志相同，26 条记录含 22 条规则轨迹，删除前后 0–26 的 27 个前缀逐一深比较相等。原声明在 `tsc --strict` 下报 4 处 TS2741。只在消费端模拟 `{ context: C, event?: never }` 后通过，重新传占位则报 4 处 TS2322。建议没有公开事件的子机采用此签名。

[调规页](../../apps/web/src/emotion-playground/stimulus.ts)的 `stimulusEvents()` 固定构造 STIMULUS。COOL_DOWN 来自机外探针，页面目前没有事件切换器。模拟自修复按字面文本替换 `isPositive = event.kind …`，迁移宜先用显式形参 `event: event.STIMULUS`，改用别名则一起更新模拟器和测试。

**共用计算时要隔离证据。** 以同一上下文调用 `recoveryAllowed`，RESET 和 PING(90) 都命中 `#1` 返回真。单表、批量今天都把 `shouldEscalate` 带入轨迹，[推理桥](../../packages/statechart-compiler/src/runtime/reasoner-facts.ts)还导出了分别为假和真的 `fact_shouldEscalate`。迁移后该表只应看见三条公共事实。建议按声明域投影共享快照，让单表和批量的值、命中、可见事实和推理种子一致。

## 参数语法的实测边界

用 Langium 4.5 的 `createServicesForGrammar` 在内存里比较[现行文法](../../packages/statechart-compiler/src/language/statechart.langium)和以下五处变体。没有写回文法或生成物。

- `RulesetDecl` 在表名后复用非空的 `Param` 列表，`FactsSection` 在 `facts` 后至多接受一个 `Param`。两者都可省略整个括号。
- `MatchTransitionBody`、`RulesetGuard`、`ChoiceState` 允许选择器后跟非空的 `ValueExpr` 实参列表。前两处保留原交叉引用。保留 `InvokeBranch` 对 `event.output` 的专用边界。

42 份旧输入均可解析。忽略定位、容器指针和新增的空数组，按引用文本对照，语法树保持一致。按上表在内存中迁移 12 份文件、25 个声明、10 条事实、21 处调用，42 份均解析成功。开发模式三轮各有相同的 4 条 `RuleAndExpr` / `RuleOrExpr` 前瞻提示。仅验证解析，尚无新类型检查、生成或运行时实现。

同名 `type X` 与 `event.X`、联合、`guard guard(true)`、具名谓词和三个规则调用点可共存。模拟四期的 `pick(e: event.A, score: number) -> string fails unknown` 与 `match pick(event, 3 + 4)` 也能解析。通用节点会接受 `match ctx.n(event)` 和 `[ruleset r(1 + 1)]`。前者应始终在路径处报错，后者二期应在实参处报错。声明与调用都拒绝空括号。LSP 识别事件形参须按绑定身份处理 `e.type`，不能只匹配字符串 `event.type`。

## 需要保住的调用边界

- **共享与路由**。42 份文件中 13 处规则型 `choice` 均选无事件表，5 处共享事件转移均未直接调表。应补测[现有 Routing 夹具](../../packages/statechart-compiler/tests/guard-matrix.test.ts)。`on A | B | C -> match positive(event)` 再到 `choice Check`，两次都保留实际触发器。SEND 通过 `raise C` 产生内部事件，机外不能输入 C，机内不能用 SEND 替代 C。声明只列 A、B 时须指出遗漏的 C。
- **域包含**。调用点可达事件集 ⊆ 规则域。规则或事实的声明域 ⊆ 所引用的事实域。宽表 `A | B` 不能直接依赖只为 A 准备的事实，即使前面写了短路。可把事实也声明为 `A | B`，在事实内先检查 `e.type` 再读 A 的专有字段。判别标签不能消除记录自身的可选性。
- **外层分支**。[choice-triggers](../../packages/statechart-compiler/tests/choice-triggers.test.ts) 的 `take` 恒为真，却由选择器分支读 `facts.copied`。建议把外层分支视为独立消费者，按 [choiceTriggers](../../packages/statechart-compiler/src/language/choice.ts) 分析 GO、BACK、历史及并行进入。若 BACK 不带 n，不能向必填槽位传值。无须给 `take` 硬加一个未使用的参数，也不能重新求值。读取整包 `facts` 只能看到当前域允许的键。
- **生命周期**。[Stable、Timed 和 Gate](../../packages/statechart-compiler/tests/guard-actor.test.ts) 覆盖了模型文件里没有的定时标签和混合域。Stable 需要读取定时器标签。Timed 还会在超时路径重用业务守卫。Gate 同时消费 GO 和内部 CHECK。仅支持公开事件会丢失这些场景。建议为真正读取生命周期标签的表保留私有 `trigger.Lifecycle`，只给 `type`，不透传计时器或调用结果。混合域按标签先分支，纯私有表不生成可公开调用的签名。不要用任意 `{ type: string }` 扩宽公开输入。
- **一次读取**。[Stable 的消费端](../../packages/statechart-compiler/tests/guard-consumer.mts.txt)要求 `computeFacts` 对 GO 的 `ok` getter 只读一次。机外校验已读取的声明字段须复用其值，不能先检查再读一遍。只按声明检查载荷，不枚举额外键或深入 `unknown` 宿主对象。机内维持原有守卫短路和读取时机。

## 建议联合裁定

机外继续传 `{ context, event }`。声明中的 `e` 只决定表内如何引用，重命名不改变 JSON 键。无事件表应允许只传 `context`。迁移时注意[雾港的 Input](../../apps/web/src/harbor/game.ts) 从无参表 `progress` 的入参反推最后一个事件的类型，应改用机器公开事件类型，并在类型为 TUNE 时单独构造 `decode` 的入参。

1. **公开返回值**。报告接口统一用 `ok: false`。现有生成函数直接返回业务值或轨迹。[雾港](../../apps/web/src/harbor/game.ts)直接判断布尔结果。最小 TS 对照中，旧 `if (result)` 换成对象返回后仍通过严格编译，`{ ok: true, value: false }` 和错误对象都进入真分支。建议保留直接取值函数，输入错误抛出带规则名、期望标签和字段路径的类型化错误，另给生成端提供返回报告的入口。若要求生成端只返回报告，建议显式改名迫使调用者迁移。拒绝同一函数混合返回裸值和错误对象。
2. **跳过与失败**。建议批量返回 `{ results, skipped }`，只把执行成功的轨迹放入 `results`。例如 `skipped.verdict = { status: "skipped", actual: "VOTE", expected: ["REPORT"] }`。无事件输入时仅执行无参表。已提供却缺失有效标签、未知或私有事件须报错。[CLI](../../packages/statechart-compiler/src/cli/cli-util.ts) 当前把缺省事件补为 `{}`，分派前要区分省略与畸形输入。先按标签分派，域匹配后才核验声明的必填键、嵌套载荷和有限数。多余键不扩大事件域。跳过不读载荷，不记步数，不交给 `toReasonerFacts`。报告层应读取本次快照，不能沿用[取首张声明表的 facts](../../packages/statechart-compiler/src/runtime/agent-tools.ts)。
3. **事实失败时机**。在 Emotion 的公共块加入 `scale = 80 / ctx.trust`，以 trust 0 和 COOL_DOWN 求值，现行实现先报除零。无事件依赖只保证可见性，不能保证计算成功。建议先筛选，全跳过时不跑任何事实。有消费者时沿用 [ADR 0016](../adr/0016-optional-value-narrowing.md) 的块内预计算，保留错误位置和整批失败，不能用 `skipped` 掩盖失败。单独请求事实或仅声明事实的模型仍可求值。批量共享一次快照，每个实际执行的表从相同的事实成本起算。

四期增加业务参数时，事件槽若存在则排第一，继续绑定同一个当前事件。批量调用的业务参数需按表提供，缺参属于输入错误，不得冒充域外跳过。事件域的判定、`ruleId` 与证据归属不随返回推断或 `collect` 迁移而改变。
