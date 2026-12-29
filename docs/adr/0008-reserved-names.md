# ADR 0008 · 保留字、上下文关键字与内建类型名

状态 `Accepted`

TASK-56、TASK-57 以 `a61ef65` 为基线。本决策替代 [ADR 0007](0007-builtin-adt-errors.md) 中允许自定义类型覆盖内建类型的约定。

## 背景与约束

`.sc` 的声明可以连续书写，换行和注释不能消除歧义。假设同目录声明了 `error Declined`，`actions { log fails Declined }` 既像三个动作，又像给 `log` 误加失败子句。把 `fails` 全面保留会破坏已有的动作名和字段名。忽略误写则会悄悄多声明两个动作。

类型名冲突会改变生成的接口。在基线模型 `machine M { type unknown = string actors { load: number fails unknown } }` 中，Effect 包把 `unknown` 解析成机内字符串别名，宿主无法返回任意业务失败。单机生成与模块生成还可能因私有名称的处理方式不同而给出不同结果。

## 候选与取舍

- 保留所有语法词会让 `ctx.input`、`event.output` 和既有的 `ruleset tags` 失效。允许有明确语法位置的词用作名称，遇到歧义用已有的区块边界表达意图。暂不引入分号、转义标识符或换行语义。
- 先把 `strategy`、`first`、`collect`、`sum`、`max` 从保留字移入上下文关键字。这五个词原本就能出现在路径里，现在可以声明对应的字段、动作和规则。`type` 和 `facts` 继续保留，避免事件标签被同名载荷覆盖，以及构造器与事实路径冲突。
- 对错误位置的 `fails` 只给警告可能让模型通过校验，却没有声明预期的失败类型。保留错误级别，接受可见类型集合变化会影响连续裸名称的代价。
- 只特判 `fails unknown` 仍会让普通类型引用、泛型和构造器受同名声明影响。统一在类型声明处报错。旧模型需要一次显式迁移。

## 决策与非目标

### 现行保留字清单

[语法](../../packages/statechart-compiler/src/language/statechart.langium)区分大小写。普通标识符以 ASCII 字母或下划线开头，后续允许字母、数字和下划线。`$` 不属于标识符。以下 33 个词或符号不能充当 `Identifier`，包括 29 个语法关键字、3 个字面量和独立通配符 `_`。`_id` 仍是普通名称。

| 位置           | 保留字                                                                                                           |
| -------------- | ---------------------------------------------------------------------------------------------------------------- |
| 声明与区块     | `machine`、`data`、`newtype`、`type`、`context`、`events`、`actions`、`guards`、`actors`                         |
| 状态与转移     | `initial`、`state`、`parallel`、`region`、`final`、`entry`、`exit`、`on`、`after`、`invoke`、`onDone`、`onError` |
| 规则与匹配     | `facts`、`ruleset`、`match`、`is`、`where`、`and`、`or`、`not`                                                   |
| 字面量与通配符 | `true`、`false`、`null`、`_`                                                                                     |

限定路径有两处例外。`PathSegment` 还接受 `facts`，点号后的 `PathTail` 另接受 `type`，例如 `facts.ready` 和 `event.type`。路径能解析不代表一定能取到值。

[ADR 0021](0021-pure-predicates.md) 仅保护内建调用名 `toBe`，禁止谓词和构造器占用。字段、动作或显式宿主守卫仍可同名，保留字清单不变。

### 可用作标识符的上下文关键字

`Identifier` 通过 `ActionName` 接受 [`if`](0024-pattern-if.md)、[`Option`](0026-optional-event-domains.md)、`input`、`output`、`assign`、`choice`、`tags`、`timeout`、`history`、`deep`、`shallow`、`reenter`、`internalEvents`、`emitted`、`raise`、`emit`、`services`、`fails`、`delays`、`error`、`guard`、`predicate`、`event`、`strategy`、`first`、`collect`、`sum`、`max`、`count`，另接受 `requires`。旧拼写 `failure` 经 `LEGACY_FAILURE` 仍可作名称，仅在旧失败子句位置提示改用 `fails`。

[ADR 0013](0013-count-strategy.md) 加入 `count` 后，`strategy` 和五个策略名在 `ActionName` 中通过 `'strategy' | RuleStrategy` 统一接入。只改 `Identifier` 会使 `actions { first }` 通过而 `actions { log first }` 失败，因为后续动作直接使用 `ActionName`。`PathSegment` 通过 `Identifier` 接受这些词，去掉原来重复的字面量分支可以消除前瞻歧义。新增 `RuleStrategy` 取值也会同时扩大可用名称，需复查解析兼容性。

- Actor 和 `strategy first` 规则集可声明 `fails E`。在 `actions`、`guards`、`delays` 中，若无参且无服务要求的 `fails` 前面已有声明，后面紧跟一个与可见类型同名的裸名称，[校验器](../../packages/statechart-compiler/src/language/operations.ts)会报错。可见类型包括内建、同目录顶层和本机类型。后继声明有参数或服务要求时不触发此诊断。
- 若确实要按顺序声明三个动作，写 `actions { log } actions { fails } actions { Declined }`。守卫、延迟同理。仅将 `Declined` 移到下一行无效。
- `actions { log requires Audit }` 声明一个依赖服务的动作。名为 `requires` 的无参动作可放在区块首尾，带参数时也可放在中间。守卫和延迟列表中的裸 `requires` 也应放在区块首尾。

### 只在类型声明处受保护的名称

[内建类型表](../../packages/statechart-compiler/src/language/value-types.ts)含 34 个名称。无论是否使用，文件顶层和机内的 `type`、`newtype`、`data`、`error` 同名声明都在名称处报 `builtin-type-redeclaration`。引用共享类型或子机签名的文件也会得到相关依赖错误。字段、事件、动作等仍可使用这些名称。`null` 是字面量，已在上表列出。

| 类型参数个数 | 内建类型                                                                                                                                        |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| 0            | `string`、`number`、`boolean`、`undefined`、`void`、`unknown`、`never`、`any`、`object`、`bigint`、`symbol`、`Date`、`Error`、`RegExp`          |
| 1            | `Option`、`Promise`、`PromiseLike`、`Array`、`ReadonlyArray`、`Set`、`ReadonlySet`、`Partial`、`Required`、`Readonly`、`NonNullable`、`Awaited` |
| 2            | `Result`、`Record`、`Map`、`ReadonlyMap`、`Pick`、`Omit`、`Exclude`、`Extract`                                                                  |

迁移时先区分引用的目标。将旧的 `data Result` 改为 `data PaymentResult`，同步修改它的类型引用、构造器、模式与宿主导入，保留内建的 `Result<T, E>`。将私有字符串别名改为 `LocalText`，任意业务失败仍写 `fails unknown`，只接收字符串失败时写 `fails LocalText`。省略 `fails` 的 Effect Actor 仍使用 `never`。

### 其他局部限制

这些约束只作用于特定位置或输出目标，不扩大上面的语法词表。

- [语义校验](../../packages/statechart-compiler/src/language/statechart-validator.ts)为记录字段和 `error` 载荷保留 `_tag`、`_adt`。规则集名不能等于 `rule_contribution` 或以 `fact_` 开头。`ctx`、`context`、`event`、`facts` 和 `input` 在相应表达式中用作取值路径的根。
- [v6 类型生成](../../packages/statechart-compiler/src/v6/types.ts)对输出绑定名另检查 `globalThis`、`any`、`await`、`bigint`、`boolean`、`break`、`case`、`catch`、`class`、`const`、`continue`、`debugger`、`default`、`delete`、`do`、`else`、`enum`、`export`、`extends`、`false`、`finally`、`for`、`function`、`if`、`implements`、`import`、`in`、`instanceof`、`interface`、`let`、`never`、`new`、`null`、`number`、`object`、`package`、`private`、`protected`、`public`、`return`、`static`、`string`、`super`、`switch`、`symbol`、`this`、`throw`、`true`、`try`、`typeof`、`undefined`、`unknown`、`var`、`void`、`while`、`with`、`yield`。
- [v6 机器生成](../../packages/statechart-compiler/src/v6/emit.ts)对状态、事件、操作和延迟名称检查 `Object.prototype` 自有键。Node 26 下有 `constructor`、`__defineGetter__`、`__defineSetter__`、`hasOwnProperty`、`__lookupGetter__`、`__lookupSetter__`、`isPrototypeOf`、`propertyIsEnumerable`、`toString`、`valueOf`、`__proto__`、`toLocaleString`。

## 可重复证据

在 Linux、Node 26、pnpm 12 上运行以下命令。操作契约测试对照可见类型引入前后、换行和拆块，内建类型测试遍历类型表并核对名称范围。模块与子机测试区分相关依赖和无关文件。策略词用例核对连续动作、事件与状态引用，并对照浏览器与 v6 生成代码的字段读取与策略求值。

```sh
pnpm run build:packages
pnpm exec vp test run packages/statechart-compiler/tests/{operation-contract,rule-differential,validation-boundaries,event-protocol,builtin-adt,module,child-validation,builtin-consumer}.test.ts
pnpm run verify
```

核对清单时，从语法的单词字面量和 `_` 中排除 `Identifier` 经 `ActionName`、`RuleStrategy` 等规则接受的所有词，再单独核对 `LEGACY_FAILURE` 和路径例外。类型清单按 `builtinTypeArity` 的键和值核对，包含 [Option 与 Result](../../packages/statechart-compiler/src/language/builtin-adt.ts)。扩展上述任一集合时同步更新[语法手册](../DSL-SYNTAX.md)并复查现有模型。

## 回滚与复查条件

若合法标识符被误拒、有关依赖漏报或不同入口生成的失败类型再次分歧，保存最小模型与诊断，恢复配套的编译器、模型和生成包后复测。引入用户泛型、显式分隔符或新的内建类型时重审兼容性与迁移方式。
