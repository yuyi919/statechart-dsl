---
id: DRAFT-12
title: 语法演进第四阶段 · 评估声明块局部消歧与破坏性变更
status: Draft
assignee: []
created_date: '2026-12-23T10:07:17Z'
updated_date: '2026-12-24T16:09:32Z'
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

## 保留声明块局部收紧的选项

继续按 ADR 0008 与 DRAFT-7 管理全局保留字。只在下一次改动 `actions`、`guards`、`delays` 声明时评估具体歧义位置，不扩大全局词表，不限制字段、事件或路径命名。保留 `strategy`、`first`、`collect`、`sum`、`max` 作为名称的能力。`where`、`match` 已保留。

- **`fails` 与可见类型**。`actions { log fails Declined }` 在没有同名类型时可表示三个动作，同目录增加 `error Declined` 后会报错。换行和注释不能消歧。实测 `actions { log } actions { fails } actions { Declined }` 在两种情况下均可用。Issue #3 同时提出区块内禁用 `fails` 和拆块绕法，二者冲突。优先对比现行启发式、只限制歧义槽位并提示拆块、只在歧义处要求显式边界。保留独立 `actions { fails }` 作为兼容用例，分别检查守卫和延迟。
- **`requires` 与声明终点**。`statechart.langium` 的 `FirstAction` / `TrailingRequires` 用于区分动作名与依赖子句。`actions { log requires Audit, record }` 现为一个动作请求两个服务，移除服务 `record` 会报未知服务。直接把逗号当声明分隔符可能吞掉依赖。先验证首项、中间、尾项、带参及服务列表，再判断能否减少特判。旧 `failure` 的 `LEGACY_FAILURE` 迁移诊断单独保留。暂不强制全局分隔符、换行语义或零参操作括号。

## 其余有迁移成本的选择

- **空命中**。DRAFT-9 已将无 `_` 的 `max` 警告提前到第一阶段。本阶段再比较保留默认 `0`、强制显式兜底、使用 `Option<number>` 表达缺失，审计负数域、调用方、轨迹与贡献。普通 `first` 缺兜底当前为 Warning，未命中会抛错，用作 `choice` 选择器时缺兜底为 Error。先评估可证明的穷尽性再考虑收紧。保留 `sum` 和 `collect` 的默认 `0` 和 `[]`。
- **返回类型与构造器**。`collect -> string` 和 `collect -> string[]` 当前都得到字符串数组，先推荐数组写法，迁移须覆盖嵌套数组。保留 `first` 的 `-> T fails E`，Pure 和 Effect 都返回完整 `Result<T, E>`，不隐式补 `Ok`。零参构造器统一写法另评估兼容期，保留现行 `Timeout()` 与值位置的 `Option.None`、`Mood.Calm`。
- **状态参数**。现有非重入参数化自转移省略实参，显式 `reenter` 要传全参数。对照 `input.`、候选 `param.` 和 `keep` 的绑定遮蔽、旧名称冲突及进入退出轨迹。换前缀仍可能被同名绑定遮蔽，暂不强制迁移。

## 裁定证据

用旧语料对照语法树、引用、诊断和迁移后的可读性，覆盖跨文件类型增删。以 CLI、LSP、浏览器零 `eval`、Pure / Effect 的结果、依赖、规则证据及 Actor 生命周期为准。无法保留合法名称、出现漏报或静默改义时，保留现状并记录最小反例。采纳前各写短 ADR，明确迁移期、定位诊断和回滚方式，按影响同步手册、TextMate、VS Code、示例、提示词与独立 Skill。
<!-- SECTION:DESCRIPTION:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
TASK-71（640ff2c → 588040f）。Q12 有可见类型时 20/20 份终稿均采用三块 actions，实际调用顺序正确。固定对照复现可见类型改变 fails 的解析，以及 log requires Audit, record 被读成单动作请求两个服务。拆块后两版的 IR 都是两个动作。Q04 旧提示词首稿 5/5 在 query 声明和 invoke 两处加了空括号，两版均拒绝，仅去掉这两对括号即通过。新版提示词已有贴近的例子，宜先补局部诊断。Q02 两版均有意保留 max 空命中，增加 _ => 0 会新增一条命中记录。暂无证据支持扩大保留字或强制兜底。详见 docs/discussions/2026-12-24-syntax-blind-trial.md。
<!-- SECTION:NOTES:END -->
