# ADR 0021 · 显式依赖的纯谓词与具名守卫

状态 `Accepted`

## 动机与取舍

[联合评审 #6](https://github.com/yuyi919/stateclause/issues/6) 在 `71ad127` 的 41 个模型中找到 24 张形如 `条件 => true | _ => false` 的表。为普通判断生成独立证据增加样板。采纳方案 A，依赖在调用点可见，保留有轨迹消费者的 `canProbe`、`mayRetry` 和多臂决策。否决捕获环境的无参计算属性、守卫内联比较和裸路径，以免隐藏依赖、重复条件及引入 `where` 边界歧义。也不以宿主可覆盖的默认体代替模型不变量。

## 一期契约

1. **TASK-110**。机内 `predicate stale(sent: number, today: number) { sent != today }` 至少有一个显式类型形参，支持内联联合。只读参数、局部模式绑定，可构造可见类型、无环调用本机谓词。禁止隐式捕获 `ctx`、`context`、`event`、`input`、`facts` 和调用宿主或规则表。主体及逻辑操作数严格为布尔值，不导出绑定或收窄。可在运行时值和条件位置调用，包含事实、规则、分支、赋值和实参。静态初值与模式不开放调用。
2. 局部替代 [ADR 0012](0012-guard-composition.md) 和 [ADR 0017](0017-mixed-guards-and-shared-events.md) 的裸宿主语法。`[]` 仅组合 `p(args)`、`guard name` / `guard name(args)`、有兜底且无失败通道的 `first -> boolean` 表 `ruleset name`，支持括号与 `not` / `!`、`and`、`or`（优先级递减）。`guard`、`predicate` 通过 ActionName 保持上下文词，不改变无分隔符声明。`[guard guard(true)]` 调用名为 guard 的宿主。旧 `[online]` 在名称处报 Error 并提示 `[guard online]`。宿主同名的裸调用禁止静默改绑，即使存在同名内建也提示加前缀或改名。
3. 从左到右短路。到达叶子后先从左到右按值求实参各一次，再进入函数体。跳过时连实参也不读，重复出现独立求值。需要延迟读取时拆成两个叶子。规则叶子到达后按原依赖顺序预计算事实，再选臂。事实可调用谓词，反向禁止。谓词无宿主覆盖权、无独立 `ruleId` 或 `matchedArms`。
4. **TASK-111**。唯一内建 `toBe(path, literal)` 只作直接守卫叶子。第一参是当前作用域可读的字段路径，第二参是类型可赋给该字段的字符串、有限数字（含负数）、布尔或 `null` 字面量。先检查 AST 形状，拒绝分组、算术、嵌套调用、`undefined`、未确定的 `any` / `unknown` 和越界字面量。`"Night" | "Day"` 拒绝 `"Dusk"`，不改变 [ADR 0019](0019-comparison-and-constants.md) 的一般比较。仅到达时读一次，降低为 `literalEq`，双入口直接生成 `===`，不向外收窄。`null` 不匹配缺键或 `undefined`。后者的长期设计见 DRAFT-30。

## 实现与验证

纯守卫用 `path=QualifiedName` 和非空实参，与值调用共用目标解析。保留宿主和规则的原生引用。单一 PredicateDecl 交叉引用会提前拒绝内建名，故用 SymbolLinks 连接用户声明。按完整名称区分谓词、受保护内建和构造器，冲突报错，禁止按大小写或元数猜测。内建静态表以限定名为键，仅记录 site、params、op、doc。禁止 `predicate` 或构造器占用 `toBe`，不扩大全局保留字。二步间文法和生成物不变，不注册未来函数。

Pure / Effect、CLI 和浏览器零 `eval` 共享规则结果和诊断，规则求值不执行转移。outline 的 predicates 只含用户声明，宿主 slots 不变。同步 LSP、TextMate、扩展、手册、描述符、提示词、Skill 与示例。每步执行 `pnpm run build:packages`、`pnpm run verify`、`node scripts/check-generated.mjs`、`pnpm run check:pack`。出现静默改绑、短路或证据漂移时回退对应实现与模型，保留反例。

## 分期

一期按上述两步独立验收。二期 TASK-112 以 [ADR 0022](0022-rule-event-domains.md) 的 `(event: VOTE)` 声明事件输入域，调用时显式传 `event`。三期 TASK-113 处理可覆盖宿主守卫默认体与可选绑定。四期 TASK-114 处理带参规则表（至多一个自由业务参数）、局部返回推断和统一 `collect`。三期见 [ADR 0023](0023-default-guards.md)，四期见 [ADR 0025](0025-ruleset-inputs-and-results.md)。暂不支持跨机谓词、嵌套规则调用或跨函数隐式收窄。
