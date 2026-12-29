# ADR 0011 · 调用结果分流与分支条件

状态 `Accepted`

> 拼法更新见 [ADR 0024](0024-pattern-if.md)。模式守卫已改用 `if`，状态类型精化仍用 `where`。

## 动机与约束

TASK-64 承接 DRAFT-10。以 `375bb0a` 为基线，查询成功后即使只用结果决定下一步，也要先写入上下文再进 `choice`。需要将结果交给宿主时，[Lookup](../../skills/stateclause/examples/lookup.sc) 的写法仍然适用。沿用 [ADR 0005](0005-module-binding.md) 的作用域和快照，以及 [ADR 0007](0007-builtin-adt-errors.md) 的结果与失败边界。

## 方案与边界

- 在 `invoke` 内允许 `onDone -> match event.output { | Result.Ok(n) where n > 0 => Paid(n) | _ => Review }`。保留原有的可选前置守卫，先试守卫，再读取一次完成值。使用 Actor 解包后的成功类型或子机声明的输出类型。`Result.Err` 仍属成功值。调用失败走 `onError`，父机取消不补发事件。拒绝在容器完成、失败分支、无输出子机上匹配完成值。
- 事件规则集 `match`、成功结果 `match` 和 `choice` 共用 `模式 where 条件 => 目标`。按顺序尝试，模式成功才计算条件，为假则继续。外层绑定只在本臂条件与右侧可见，嵌套 `is` 仍遵守其自身作用域。沿用规则条件的求值与短路语义。仅用规则集选择时有本次 `facts`。只用无条件臂证明覆盖，带条件的 `_` 不兜底，被前臂完整覆盖的条件臂报 Error。兼容既有穷尽模式之后的无条件 `_`。
- 两种 `match` 保留目标传参、重入、赋值与动作。各右值读取旧快照，目标态观察新值。`choice` 继续禁止重入和动作。拒绝把条件当成状态进入约束、跨臂泄漏绑定，或用合成状态及隐藏字段改写调用生命周期。暂缓任意选择表达式、逗号合取和 [守卫扩展](0012-guard-composition.md)。

## 兼容与验证

`match`、`where` 都是 [现有保留字](0008-reserved-names.md)，`event.output` 沿用路径。`=>` 明确终止条件。无分隔符声明、内建名保护和既有选择器均不变。选择器越界、绑定越界和不穷尽在相应位置报 Error。若旧模型的执行次数、快照或取消行为改变，回退新增路由，保留显式赋值再选择的写法。

用真实 Pure / Effect Actor 比较输出分支、调用次数与动作顺序。CLI 及浏览器零 `eval` 校验并对照选择规则和绑定，不模拟状态执行。同步 IR、结构图、LSP、TextMate 和 VS Code 产物，复核手册、描述符、提示词、示例和独立 Skill。运行 `pnpm run build:packages`、专项测试、`pnpm run verify` 和 `node scripts/check-generated.mjs`，证据见 TASK-64。
