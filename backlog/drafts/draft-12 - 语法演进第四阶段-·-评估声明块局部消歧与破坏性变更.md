---
id: DRAFT-12
title: 语法演进第四阶段 · 评估声明块局部消歧与破坏性变更
status: Draft
assignee: []
created_date: '2026-12-23T10:07:17Z'
updated_date: '2026-12-28T11:31:57Z'
labels:
  - dsl
  - syntax
  - grammar
  - migration
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
源自 Issue #3、#4 与 Gemini 对局部上下文限制的建议。基线 `8882298`，见本地交接稿 `docs/adr/0009-syntax-review-handoff.md`、ADR 0004、0007、0008。以下各项有迁移成本，需分别裁定和回滚。

## Issue [#2](https://github.com/yuyi919/statechart-dsl/issues/2) 与 [#3](https://github.com/yuyi919/statechart-dsl/issues/3) 已完成复核收口

依据 [TASK-71 语法盲测](../../docs/discussions/2026-12-24-syntax-blind-trial.md)，本轮对声明歧义和 `max` 空命中作如下裁定。其余兼容性问题仍保留为草稿。

## 声明块只在歧义槽位补诊断

Q12 在同名类型可见时，20/20 份终稿均正确拆成三个 `actions` 块，调用顺序符合预期。继续不扩大区块内保留字，不强制声明分隔符。后续优先仅在裸名称后紧跟 `fails`、`requires` 或 `failure` 且存在歧义的槽位精确定位，指出可能的解读并提示拆块。

继续按 ADR 0008 与 DRAFT-7 管理全局保留字。只在下一次改动 `actions`、`guards`、`delays` 声明时评估具体歧义位置，不扩大全局词表，不限制字段、事件或路径命名。保留 `strategy`、`first`、`collect`、`sum`、`max` 作为名称的能力。`where`、`match` 已保留。

- **`fails` 与可见类型**。`actions { log fails Declined }` 在没有同名类型时可表示三个动作，同目录增加 `error Declined` 后会报错。换行和注释不能消歧。实测 `actions { log } actions { fails } actions { Declined }` 在两种情况下均可用。Issue #3 同时提出区块内禁用 `fails` 和拆块绕法，二者冲突。保留独立 `actions { fails }` 作为兼容用例，分别检查守卫和延迟。
- **`requires` 与声明终点**。`statechart.langium` 的 `FirstAction` / `TrailingRequires` 用于区分动作名与依赖子句。`actions { log requires Audit, record }` 现为一个动作请求两个服务，移除服务 `record` 会报未知服务。直接把逗号当声明分隔符可能吞掉依赖。先验证首项、中间、尾项、带参及服务列表，再判断能否减少特判。旧 `failure` 的 `LEGACY_FAILURE` 迁移诊断单独保留。暂不强制全局分隔符、换行语义或零参操作括号。

## 已移交与核销

- **已转 TASK-114**。`collect` 的元素类型与结果数组由 ADR 0021 四期统一。迁移须覆盖现有 `collect -> string`、`collect -> string[]` 和嵌套数组。
- **已由 TASK-96 核销**。经 `facts` 别名读取确定未声明的字段，在首个错误段报 `unknown-fact-field`，见 [ADR 0020](../../docs/adr/0020-fact-field-diagnostics.md)。这不涵盖多事件缺键、可选字段或下文的宿主额外键问题。

## 其余有迁移成本的选择

- **空命中**。DRAFT-9 已将无 `_` 的 `max` 警告提前到第一阶段。新版盲测 20 份带告警的终稿中，10 份在 Q02 有意依赖 `max` 空命中默认 `0`，另 10 份是 Q10 的旧值读取。补写 `_ => 0` 会让原本为空的 `matchedArms` 多一条命中记录。保留现有 Warning 和默认 `0`，暂不强制 `max` 显式写 `_`。后续若重议 `Option<number>` 表达缺失，仍需审计负数域、调用方、轨迹与贡献。普通 `first` 缺兜底当前为 Warning，未命中会抛错，用作 `choice` 选择器时缺兜底为 Error。先评估可证明的穷尽性再考虑收紧。保留 `sum` 和 `collect` 的默认 `0` 和 `[]`。
- **构造器与失败通道**。保留 `first` 的 `-> T fails E`，Pure 和 Effect 都返回完整 `Result<T, E>`，不隐式补 `Ok`。零参构造器统一写法另评估兼容期，保留现行 `Timeout()` 与值位置的 `Option.None`、`Mood.Calm`。
- **状态参数**。现有非重入参数化自转移省略实参，显式 `reenter` 要传全参数。对照 `input.`、候选 `param.` 和 `keep` 的绑定遮蔽、旧名称冲突及进入退出轨迹。换前缀仍可能被同名绑定遮蔽，暂不强制迁移。

## 裁定证据

用旧语料对照语法树、引用、诊断和迁移后的可读性，覆盖跨文件类型增删。以 CLI、LSP、浏览器零 `eval`、Pure / Effect 的结果、依赖、规则证据及 Actor 生命周期为准。无法保留合法名称、出现漏报或静默改义时，保留现状并记录最小反例。采纳前各写短 ADR，明确迁移期、定位诊断和回滚方式，按影响同步手册、TextMate、VS Code、示例、提示词与独立 Skill。
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
TASK-71（640ff2c → 588040f）。Q12 有可见类型时 20/20 份终稿均采用三块 actions，实际调用顺序正确。固定对照复现可见类型改变 fails 的解析，以及 log requires Audit, record 被读成单动作请求两个服务。拆块后两版的 IR 都是两个动作。Q04 旧提示词首稿 5/5 在 query 声明和 invoke 两处加了空括号，两版均拒绝，仅去掉这两对括号即通过。新版提示词已有贴近的例子，宜先补局部诊断。Q02 两版均有意保留 max 空命中，增加 _ => 0 会新增一条命中记录。暂无证据支持扩大保留字或强制兜底。详见 docs/discussions/2026-12-24-syntax-blind-trial.md。

## 旧模型的校验兼容性（TASK-78 结构整理之外，待单独裁定）

`60e6bb1` 与 `60f2ec3` 都能复现。`src/language/machine-values.ts` 中的 `checkOperations`、`checkInit`、`strictTransitions` 控制部分旧式实参和默认值的校验，`statechart-validator.ts:284` 还按语法选择字段检查的归属。ADR 0012 明确保留旧式守卫的校验边界，移除 v5 未废止它。TASK-72 已补齐可能缺值的必填实参，本条讨论另一个仍会影响旧模型的类型不匹配。

```sc
machine M {
  events { GO(n: number, text: string) }
  context { label: string = "" }
  actions { show(s: string) }
  guards { ok }
  initial Start
  state Start { on GO [ok] -> Done / show(event.n) }
  final Done
}
```

- `60f2ec3` 上 `validate --json` 零诊断，`emit-pkg --effect` 后 `tsc --strict` 在 Pure 报 TS2345，在 Effect 报 TS2322。只换成 `[(ok)]` 就在 DSL 报 Error。去掉守卫也能复现，增加一个无关的 `error Timeout` 同样触发校验。
- **已验证绕法**。上例只改为 `show(event.text)`，保留两端接口，CLI 零诊断、双入口严格编译通过。若业务必须展示数字，可先由宿主格式化并传入 text，不能默认隐式转换。对于只有 `n` 的模型，实测对齐事件与动作类型也可通过。生成后继续跑严格 TS，勿把无关声明当开关。
- **初始化**。用已修正的动作，单改为 `label: string = 1`，CLI 零诊断，双入口 TS2322。换回 `""` 两端通过。此前使用新语法的机器已能发现这类错误。
- **待裁定**。先用 TASK-78 的对照矩阵核对现有夹具和外部迁移成本。按槽位比较保留现状、过渡期 Warning、直接 Error，尤其核对 `validation-boundaries.test.ts` 的 `save(event)`、旧生命周期事件和默认值。建议先统一可证明的不匹配，暂缓不确定的动态投影。正式改变接受边界需短 ADR 与维护者确认，独立于 TASK-78，不涉及混合守卫。

TASK-78 盘点见 docs/discussions/2026-12-24-validation-boundaries.md。9aec833 的 1,559 组输入在重构后诊断相同。模拟三项全开不影响 32 个已跟踪模型，但 5 组原通过夹具新增 10 个 Error，9 组已报错输入的诊断改变。仅 Dispatch 原生成物严格 TS 失败，实测改用 save(event.user.name) 和 save("failed") 双端通过。其余四组涉及可达生命周期、计时器与允许缺值的投影、刻意触发的运行时必填异常。建议分开裁定静态错配立即报错还是先警告、动态投影精度和必填保护。
另在 Numeric / Unavailable 复现 TS 结构类型允许传入额外字段。EMPTY 多带 row.n = "oops" 时严格 TS 通过，Pure 与 Effect 的 observe 均收到字符串，BAR 和 FOO 的多余字段亦可复现。已验证宿主按事件标签及嵌套分支校验输入、仅用允许的字段重建对象，可保留 0 和正常值、拒绝无效数值并避免透传额外键。是否加强生成侧防护待裁定。TASK-78 未改任何接受边界或运行时行为。

### TASK-58 的手写模型对照（2026-12-26）

在 f0f5512 的语言边界上，以下独立模型均能通过 `statechart-cli check`。实测 `generate` 后用 TypeScript 7.1.2 严格编译，并逐项换名复验。

- ADT 取名 `ctx`，上下文默认值 `flag: ctx = ctx.Ready` 误生成 `context.Ready`（TS2304）。改为 `flag: Flag = Flag.Ready` 通过。默认值手写未声明的 `D.Typo` 也可能漏检（TS2339），换成已声明的 `D.Known` 通过。
- `data Flag { Ready isReady }` 与生成的守卫重名（TS1117），`data D { A(_tag: number) }` 覆盖判别键（TS2300）。分别用 `Ready Closed` 和 `A(code: number)` 通过。
- `type Row = { code: string }` 配合 `Pick<Row, "id">` 到 TS2344 才失败。同步使用实际字段键 `"code"` 通过。重命名还要人工核对 `Omit` 的排除键，避免静默改变形状。
- 机器 M 旁的 `data implementM` 与生成出口重名、`type import` 和状态 `constructor` 均到 v6 生成阶段才拒绝。实测换为 `Status`、`Info`、`Pending` 后生成和严格编译通过。

TASK-58 只保护编辑器自动更名，不替手改源码决定语言边界。暂用上述局部命名和生成后严格编译规避。后续分别裁定默认值中的构造器检查、判别键与生成名冲突、工具类型键不匹配是否前移到 DSL 诊断，以及按目标提示还是统一报错。无需为 F2 扩大全局保留字。

### TASK-78 复验（3d2c164）

[旧校验回归](../../packages/statechart-compiler/tests/legacy-validation.test.ts) 的同一台机器，`[ok]`、`[(ok)]` 和原模型前加 `error Timeout` 分别产生 0、2、4 条错误。第一版直接生成，TypeScript 7.1.2 严格检查在 Pure / Effect 各报 4 处类型错配。改用字符串初值、字符串常量和 `show(event.text)` 后，两端均通过。可以优先裁定确定错配，分别看待动态缺值和生命周期投影。

[Numeric](../../packages/statechart-compiler/tests/optional-values.test.ts) 的 `EMPTY` 事件变量多带 `row.n = "oops"` 时严格 TS 通过，真实双入口的 `observe` 仍收到字符串。宿主按分支重建，`EMPTY` 仅发 `{ type: "EMPTY" }`，两端均收到 `undefined`。此问题独立于确定错配，不能只用严格编译防护。
<!-- SECTION:NOTES:END -->
