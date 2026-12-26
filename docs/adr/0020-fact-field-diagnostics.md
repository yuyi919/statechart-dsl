# ADR 0020 · 通过 facts 读取未声明的字段

状态 `Accepted`

## 动机与证据

DRAFT-29 第 2 项在 `44c1c13` 仍可复现。若 `Row` 只声明了 `price: number`，直接读 `ctx.row.prcie` 会报错，写成 `copy = ctx.row` 再比较 `facts.copy.prcie > 0` 却能通过校验和严格 TS 编译。价格为 10 时，Basket 静默选中 `accept#1`。在[七人版投票](../../examples/models/werewolf/day-phase.sc)的副本中，只把查重条件里的 `facts.voted.s1` 换成 `facts.voted.s8` 就会把 1 号的重复票计入 2 号。

## 选择与兼容性

- 选 **Error**。对 `facts.<name>` 之后的各段，若有已知候选，且所有非空候选都是字段明确的记录或单变体 `data`，它们都没有声明此字段，则在首个错误段报 `unknown-fact-field`。包括嵌套、类型别名和连续事实转取。保留 ADT 自带的 `_tag`、`_adt`。事实名缺失、环和原型保护沿用原诊断。
- 否决仅给 Warning。那样 CLI 仍可成功生成计错票的模型。否决按宿主对象实际携带的额外键放行。应改为声明的字段，例如 `facts.copy.price`。确需额外数据时先声明该字段，可能缺失则标为可选。依赖未声明字段的旧脚本需要迁移。
- 否决要求每个事件或联合成员都有同一字段。任一候选声明即可保留原检查。对于 `unknown`、`any`、`object` 等无法确定字段集合的输入，不推断字段拼错。开放字典按声明的索引类型读取。继续遵循 [ADR 0016](0016-optional-value-narrowing.md) 的可选性、触发事件投影和必填值检查，保留未命中臂的惰性求值。
- 不改变词法、无分隔符声明、保留字、类型名解析或内建类型保护。CLI、LSP、浏览器零 `eval` 与 Pure / Effect 生成共用校验。合法模型的求值和证据不变。同步语法与语义手册、描述符、提示词和独立 Skill。TextMate、扩展接线和示例源码无需变更。

## 验收与回滚

按 12 个目录分别运行 `statechart-cli validate <目录> --json`，变更前后 41 份在库模型的诊断完全一致。共 0 个错误，只有 `full-syntax-tour.sc` 的不可达状态和 `triage.sc` 的 `max` 兜底警告。

[TASK-96 回归](../../packages/statechart-compiler/tests/fact-fields.test.ts)覆盖 Basket 与 DayPhase。两处拼写错误分别定位到 `prcie`、`s8`。修正后 Basket 通过严格编译，价格 10 命中 `accept#0`。原版 DayPhase 仍以 `ballot#0` 拒绝重复票。若合法投影被拒或旧检查丢失，收窄本项判定范围，保留原有运行时契约。
