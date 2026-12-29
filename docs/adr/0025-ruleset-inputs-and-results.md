# ADR 0025 · 规则表的单一业务输入与结果类型

状态 `Accepted`

## 动机与取舍

[TASK-114](../../backlog/tasks/) 落实 [ADR 0021 四期](0021-pure-predicates.md) 与 [ADR 0022](0022-rule-event-domains.md)。同一张价格表要用不同政策，也要能脱离状态机回放。把政策塞进每条事件会耦合两类输入。拒绝任意参数列表、重载、规则表嵌套和从调用方反推签名，以保留单表、单次求值、可归因的边界。

## 声明与调用

- 允许 `ruleset route(policy: Policy)` 和 `ruleset route(event: BUY | RETRY, policy: Policy)`。业务槽位最多一个，显式标类型，支持联合与记录。多个值用一个记录传递。`event:` 仅作首槽本机事件域，`facts` 仍只接受事件域。无新增关键字。业务形参不能占用 `ctx`、`context`、`input`、`event`、`facts`。只在本表条件与结果中可见，内层模式绑定优先。
- 单独用 `Param` 会把 `event: A | B` 同时解析为事件域和一般联合。只在业务形参名槽排除 `event`，复用 `Param` 节点。内存文法对照确认 45 份模型可解析，拒绝乱序、重复事件与多参，不影响无分隔符声明与内建类型保护。
- `[ruleset eligible(event, ctx.policy)]`、`on BUY -> match route(ctx.policy)`、`choice` 的 `match` 使用同一实参顺序。没有槽位就写表名。事件槽只能传当前 `event`。业务实参按调用处校验，可读可用的上下文、事件字段或状态输入，可用纯值表达式，不能用整条 `event` 冒充业务值，也不能预读尚未计算的 `facts`。到达才从左到右按值求一次，先于该次事实计算。各条触发路径都须成立。保持宿主隔离和短路。只在各入口都有业务事件时允许传 `event.type`，调用完成可传 `event.output` 对应的值，不能借实参读平台标签。

## 箭头统一描述整表结果

- 显式 `-> T` 优先。仅 `first` 可用 `-> T fails E`，两型必写，每臂仍交付完整 `Result`。省略箭头时 `sum`、`max`、`count` 固定为 `number`。`first` 与 `collect` 只看本表各臂的静态类型，字符串、数字和布尔字面量拓宽到原始类型，同一名义类型的变体归共同类型，同构数组按层处理。不能唯一确定、异构、仅 `null`、可能缺值、开放类型、结构记录和未解出的泛型（如 `Option.None`）均要求显式标注，不合成联合。
- `collect -> T[]` 每个命中臂交付一个 `T`，保持顺序、重复及嵌套层次。接受等价数组别名。空命中得 `[]`，无命中证据。写 `-> T[][]` 可收集数组。省略时先推元素再加一层。拒绝继续兼容标量和数组两解，避免数组元素被悄悄展平。旧标量注解报错并提示补 `[]`，联合元素加括号。基线 `b8990fa` 的三张收集表中，迁移 EmotionIntakeEngine 与 FullSyntaxTour，保留 triage 的 `string[]`。

## 机外协议与验收

- 无事件域或包含任一公开事件的规则有机外入口。按 [ADR 0007](0007-builtin-adt-errors.md)，业务参数与返回值（含推断、`fails`、别名与容器）不得暴露机内 `error`。将错误提升到模块顶层，或将规则限于内部事件。
- 单表直接值、轨迹和报告共享 `{ context, event?, arg }`，仅有业务参数的表要求自有键 `arg`。批量用 `{ context, event?, args: { route: policy, … } }`，按表名独立给值。形参改名不改变协议。先按域分派，不读取被跳过的表的值。对活跃表在预计算前校验必需输入并复用读取快照。缺值或类型不符按 `RuleInputError` 处理，报告 `ok: false` 且不发布部分结果。无业务槽位的原调用保持不变。
- 参数不进入 `facts` 或模式 `bindings`。事实仍按可见域投影共享，`ruleId`、`matchedArms`、首命中、空结果与 [推理事实](0004-rule-results-and-evidence.md) 契约不变。规则表 IR 分别携带事件域、可选业务参数、完整结果类型，调用只额外携带业务值。无新增宿主槽位。
- 核对 CLI、MCP、浏览器零 `eval`、Pure / Effect 与独立规则入口，验证严格 TS、真实 Actor、短路与 getter、原 870 个引用及证据。同步 LSP、TextMate、扩展、手册、提示词、Skill、示例与变更记录。若静默改绑、输入串表或合法模型证据漂移，先回退相应改动。
