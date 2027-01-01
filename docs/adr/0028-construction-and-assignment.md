# ADR 0028 · 字符串构造、记录替换和嵌套赋值

状态 `Draft`

## 动机与约束

[TASK-143](../discussions/handoffs/TASK-143/development.md) 承接[策略模型反馈](https://github.com/yuyi919/stateclause/issues/10)。宿主目前需要先准备完整标签或整条新记录。TASK-129.1 已改进非法赋值的定位。本次评估增加表达力是否值得改变[有限数算术](0014-numeric-expressions.md)和[顶层浅补丁](../DSL-SYNTAX.md#机器输入上下文赋值与终态输出)。以下决定是本轮研究建议。所有新写法仍未获采纳。

## 候选与取舍

### 字符串拼接 · 拒绝重载 `+`，延后显式构造

```sc
machine Label {
  context { label: string }
  events { SET(text: string) }
  initial Start
  state Start { on SET -> Done assign { label = event.text } }
  final Done
}
```

宿主组合 `"zone-"` 和 `"北"`，发送 `SET` 后得到 `"zone-北"`。代价是回放输入必须含完整文本。有限标签也能用规则臂返回字符串常量。新诉求是组合两个运行时片段，仍缺少必须由模型决定拼接方式的场景。

- 现行 `"zone-" + event.text` 在两个操作数上都报 `numeric-operand`。算术结果按 `number` 检查，写入字符串槽还会报 `value-type-mismatch`。只为两个已知字符串重载也会让同一棵算术树依赖类型选择操作，必须处理 `number | string`、开放类型、链式结合及分组。拒绝按宿主值切换运算、把数值转为文本或把缺值当空串。
- 若以后需要模型内构造，优先评审独立的双参纯表达式。两参均须能证明为 `string`，含已解析别名、字符串字面量或已收窄的值，结果拓宽到 `string`。可选字段须先排除缺值。无静态证明的输入不能绕过检查。动态错误须附位置，保留短路与未命中臂不求值。
- 拼法有真实兼容成本。无声明时 `concat("zone-", event.text)` 报 `unavailable-value`。若已有 `error concat(left: string, right: string)`，同形调用今天构造带 `_tag: "concat"` 的名义错误。直接保留名字或抢先绑定内建都会破坏旧模型。重新提案须证明不会改绑，遵守 [ADR 0008](0008-reserved-names.md)。

### 记录整体替换 · 采纳现有写法，延后记录字面量

```sc
machine Replace {
  type Row = { name: string, score: number, note?: string }
  input { seed: Row }
  context { row: Row = input.seed }
  events { SET(next: Row) }
  initial Start
  state Start { on SET -> Done assign { row = event.next } }
  final Done
}
```

传入完整的必填字段即可。由 `{ name: "A", score: 2, note: "old" }` 换成 `{ name: "B", score: 7 }` 时，新记录没有自有键 `note`，不会沿用旧值。空串仍为有效数据。缺必填键或 `score` 类型错误均被静态拒绝。当前替换保留事件值的对象引用。宿主应避免后续修改已交付的对象。

候选 `row = { name: event.next.name, score: 3 }` 当前在整个字面量上报 `assign-record-literal`。若需在模型内从多个来源拼出记录，先评审仅按已知、唯一的结构记录目标逐键检查的构造。拒绝缺必填键、重复键、额外键和冒充名义构造。可选键省略即缺键，拒绝隐式合并、自动填充及展开语法。显式 `undefined` 的值语义仍归 DRAFT-30。已有记录作为规则结果需显式 `-> Row`，省略时报 `ruleset-result-inference`。此处继续遵守 [ADR 0025](0025-ruleset-inputs-and-results.md)，不从调用方反推未知记录。

### 嵌套更新 · 延后路径赋值，拒绝原地修改

```sc
machine Update {
  type Board = { stats: { score: number, cap: number }, tag: string }
  input { seed: Board }
  context { board: Board = input.seed previous: number }
  events { SET(next: Board) }
  initial Start
  state Start {
    on SET -> Done assign { board = event.next, previous = ctx.board.stats.score }
  }
  final Done
}
```

宿主从当前不可变输入构造 `{ ...seed, stats: { ...seed.stats, score: 7 } }`，保留 `cap` 和 `tag`，再发 `SET`。多生产者须在宿主串行核对版本，避免用过期整条记录覆盖新值。比较同一分数从 2 改到 7 的两条路径，扩展模型把 `board` 和 `mirror` 初始化为同一对象。

| 宿主操作                       | 保存的旧快照、别名、右值 `previous`、转移动作及目标实参 | 目标 `entry` 的上下文与终态输出 |
| ------------------------------ | ------------------------------------------------------- | ------------------------------- |
| 逐层复制修改路径               | 均为 2                                                  | 均为 7                          |
| 只复制外层再修改共享的 `stats` | 发送事件前旧对象已变成 7，所有观察点均为 7              | 均为 7                          |

`board.stats.score = 7` 现报 `nested-assign-target`。若重议，仅考虑确定存在的静态记录路径。按[可选值规则](0016-optional-value-narrowing.md)证明中间对象存在，缺失时不创建空对象、不静默跳过。末段可选键可单独评审写入符合声明的值，删除另议。保留类型、别名与 `where` 约束，排除动态键、数组下标、原型链和名义标签改写。

同一补丁重复写顶层键报 `duplicate-assignment`。候选首版建议每个根只允许一次写入，静态拒绝同一叶、祖先和后代任一顺序及同根兄弟路径。若必须支持兄弟字段，须先证明所有右值、目标参数和转移动作都用旧快照求值，检查成功后按根合并为一份新记录，一次提交。多次独立浅补丁可能丢字段。

**跨区域反例。** 两个并行区域响应同一事件，各自读取旧分数 2，分别交付 `{ score: 7, cap: 9 }` 和 `{ score: 2, cap: 5 }`。在锁定的 XState 版本，结果是第二份。交换两份输入后结果跟着第二份变化。此处是两条边，单条边的重复键校验不覆盖它。让一个区域提交完整的 `{ score: 7, cap: 5 }` 可同时保留更新。跨区域的优先级与诊断仍需单独裁定，本实验不把观测顺序提升为语言保证。

## 兼容性与复审条件

本轮没有新词、声明槽、类型、IR 或执行规则。旧模型、诊断级别和定位不变，转移动作读取本补丁写入字段仍有 `action-reads-old-value` 警告。当前三种可用写法可直接用于迁移误写，不能自动猜测格式、默认值或合并策略。

再次评审前，分别提供必须由同一模型在不同宿主组合动态文本、从多来源构造固定记录，或无法可靠交付完整记录的真实案例。附现有方案的重复量或失败轨迹。路径写入还须先明确跨区域冲突与缺失路径策略。

采用任何语法前，独立提案须对照旧模型 AST、符号绑定、无分隔符声明、上下文词与路径首尾，区分记录类型、记录模式、值和赋值块。用严格 TS、CLI、Pure、Effect 和浏览器零 `eval` 对照成功、失败、规则证据、写入次序及别名，区分单表求值与真实转移。任何静默改绑、算术漂移、部分写入或跨端不一致都应退回现行方案。届时同步手册、示例、Skill、系统提示词、描述符、LSP、TextMate 和 VS Code，并复核生成包与旧模型迁移。

## 可重复证据

基线 `9c05682`，Node 26.15.0、pnpm 12.29.0、XState 6.0.0-beta.14。[测试模型及拒绝矩阵](../../packages/statechart-compiler/tests/runtime/assignment-boundaries.test.ts)扩充前三个最小模型以观测输出、规则和动作。[严格消费者](../../packages/statechart-compiler/tests/runtime/assignment-boundaries.mts.txt)在禁用字符串代码生成的 Node 下比较 Pure、Effect 与浏览器入口。候选只作语义推演和现行拒绝测试，未提供新解析器。

```sh
pnpm run build:packages
pnpm exec vp test run packages/statechart-compiler/tests/runtime/assignment-boundaries.test.ts --maxWorkers=1
```
