# StateClause 桌面扩展

[安装指南](../apps/vscode/README.md)适用于本地构建和 [CI 开发版](release.md#开发版-vsix)的未签名 VSIX。扩展只启动自带的语言服务，不会执行模型、工作区脚本或自动生成代码。首次打开本地 StateClause 文件时激活。浏览器、远程宿主和无路径缓冲区不在本版范围内。

## 语义高亮

同一个名字会随用途改变颜色。以 `Stage.Ready(item)` 为例，读到 `is Stage.Ready(item)` 是在检查类型，读到 `=> Stage.Ready(item)`（规则集右值）是在构造值。

| 用途               | 示例中着色的名字                                                  | 语义标记                                   |
| ------------------ | ----------------------------------------------------------------- | ------------------------------------------ |
| 路径根             | `ctx`、`input`、`event`、`facts`                                  | `keyword`                                  |
| 类型与带参变体     | `data Stage` 的 `Stage`、声明和模式中的 `Ready`                   | `enum`、`type`                             |
| 常量               | 无参变体 `Stage.Empty`、`Option.None` 的声明与引用，以及 `null`   | `enumMember.readonly`、`variable.readonly` |
| 构造调用           | `Stage.Ready(x)` 的 `Ready`、`Timeout()` 的 `Timeout`             | `function`                                 |
| 参数               | `Ready(item: Item)` 的 `item`、`input.seed` 的 `seed`、子机输入名 | `parameter`                                |
| 可赋值的上下文字段 | `ctx.row.price` 的 `row`、`assign { row = ... }` 的左侧           | `property`                                 |
| 只读成员与绑定     | 上例的 `price`、`event.item` 的 `item`、事实、命名延迟、模式绑定  | `property.readonly`、`variable.readonly`   |

只读按模型内的写入能力区分。变量名使用 TypeScript 常量的样式，事实仍会随输入重新求值，宿主对象也不会因此被冻结。状态的 `where { row: Item }` 引用已有字段，沿用上下文字段的样式。

颜色由主题决定。TextMate 在语言服务启动前提供基础着色。使用 Atom One 等默认关闭语义高亮的主题时，建议在 VS Code 的 `settings.json` 中仅为 `.sc` 打开语义高亮。这样能准确区分小写变体与字段、局部绑定与同名路径根，例如 `Option.Some(ctx) => ctx`。也可在 `editor.semanticTokenColorCustomizations.rules` 下用 `property.readonly:statechart` 等选择器单独调整。

```json
{
  "[statechart]": {
    "editor.semanticHighlighting.enabled": true
  }
}
```

## 悬停与补全

- 悬停可查看声明签名和已有文档注释。`Flow.Pending`、`ctx.order.amount`、`Payment.Paid` 按光标所在段解析。同目录子机可直接查看输入和输出。未解析或有歧义的引用可能没有提示。
- 输入 `.` 逐层查看 `ctx`、`event`、`facts`、`input`、形参或模式绑定的可见成员。`ctx.order.destination.` 能沿同目录别名和可选记录查找字段。补全只替换光标所在段，保留两侧路径。可选值仍需按使用位置处理缺失情况。`context` 用于声明，读取时写 `ctx.`。
- 多事件转移和普通联合事件域先提示共同字段及 `type`。在 `event.type == "GO"` 成立后的同一条 `and` 链和同臂结果中可补全 `GO` 专有字段。`or`、`not` 或下一臂不能沿用这个证明。同名局部绑定优先，纯谓词不会提示环境根，默认守卫只额外开放机级 `ctx`。
- 仅由业务事件进入的 `choice`，选择器实参可以补全共同载荷。分支内的 `event.` 仅提示 `type`。使用规则表选择时，可通过覆盖所有入口事件的 `facts` 读取载荷。若模式绑定也叫 `event`，则按该绑定的类型补全。
- 在 `raise` 和 `emit` 的实参中，即使还没输入右括号，也可补全 `ev` 或 `event.box.destination.ci`。接受候选仅替换当前名称，保留后续路径。
- 在 `match`、`choice` 和 `is` 的模式位置按 Ctrl+Space。若选择值为 `Decision`，直接输入 `Wait` 可补成 `Decision.Wait(_)`，已写 `Decision.` 也可继续补全。编辑器依据类型和前面无条件分支的覆盖范围筛选候选，保留已写的参数。仅[可选事件表](DSL-SYNTAX.md#显式可选事件域)的臂首直接使用 `Some(_)` 和 `None`。
- 在类型、子机、`requires` 或命名延迟位置按 Ctrl+Space 获取可见名称。对规则表调用，首个事件实参按事件域提供 `event`、`Option.Some(event)` 或 `Option.None`。若还声明了业务形参，逗号后恢复普通值补全。

## 格式化

在命令面板运行 **格式化文档** 或 **格式化选定内容**。格式化使用当前缓冲区和编辑器的缩进设置，只调整词元之间的空白。选区格式化沿用外层缩进，只修改选区内的空白。从第 0 列选中整行时也会校正首行缩进，上一行及其换行符保持原样。文档中有词法或语法错误时，两种命令都不返回编辑。缺少 `|` 等问题请先用[快速修复](#快速修复)处理。

例如，把两个事件写在一起，给第二个事件加行尾注释，再给缺席分支加独立注释。

```sc
machine Inbox{events{SEND RETRY // 再试
}ruleset received(event:Option<SEND|RETRY>){Some(_)=>true
/* 尚未收到 */
|None=>false}}
```

选用两个空格缩进后，结果如下。

```sc
machine Inbox {
  events {
    SEND
    RETRY // 再试
  }
  ruleset received(event: Option<SEND | RETRY>) {
    Some(_) => true
    /* 尚未收到 */
    | None => false
  }
}
```

- 声明、转移和规则臂各占一行。臂首按块缩进对齐，保留已有的 `|`，不填充空格来对齐 `=>`。记录、赋值、谓词和守卫默认体可保持紧凑。
- 每层缩进一级。保留表达式的手动续行和组间至多一行空行，沿用文档的 LF 或 CRLF。末尾已有换行时保留一个，也可由客户端请求插入末尾换行。
- 行尾注释跟随原来的词元，独立注释仍独占一行。注释两侧的同行关系优先于拆行，多行注释内部的空白和字符串内容原样保留。

## 定义、引用与安全重命名

在声明或用法上按 F12 跳转到定义，Shift+F12 查找引用，F2 重命名。服务按同目录模块解析当前编辑内容，包括尚未保存的修改。

- 在 [checkout.sc](../examples/models/checkout/checkout.sc) 的 `PaymentFlow(orderId: ctx.orderId)` 中，`PaymentFlow` 和左侧 `orderId` 分别指向 [payment.sc](../examples/models/checkout/payment.sc) 的子机和输入字段。右侧 `ctx.orderId` 属于父机。重命名子机输入会更新两处调用的键，保留父机字段。
- 限定路径按光标所在段操作。将 `Flow.Pending` 的 `Pending` 改为 `Accepted` 会保留 `Flow.`，即使根作用域也有 `Accepted`。ADT 变体按声明它的类型区分，`Payment.Paid(...)` 与 `Refund.Paid(...)` 互不影响。零参变体可写 `Outcome.Good`。
- 字段随接收者类型解析，可沿类型别名、嵌套记录、`facts` 和模式绑定查找。在记录模式 `{ memo }` 中，`memo` 兼作字段和局部绑定，更名会同步更新该绑定的读取。

F2 会先在内存中重新校验模块并核对引用目标。若字段可能对应多个声明、改名会遮蔽其他引用，或有语法错误的同目录文件可能漏改，先消除歧义再试。字符串和注释不会被批量替换，涉及 `Pick` / `Omit` 等静态字符串键的字段可能无法自动更名。请另行核对宿主代码、配置及外部数据。详见[符号测试](../packages/statechart-compiler/tests/symbol-editor.test.ts)。

## 诊断码与定位

在编辑器的“问题”面板或 `statechart-cli validate <文件或目录> --json` 中按 `code` 识别语义诊断。同一条诊断沿用相同的级别和源码范围。LSP 行列从 0 起，CLI 的 `line`、`column`、`endLine`、`endColumn` 从 1 起，均按 UTF-16 计列且不含终点。同目录共享类型或子机签名出错时，使用处保留原码，位置指向本文件的引用，消息标明来源。

| 常见诊断                                                                                         | 定位与处理                                                                               |
| ------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| `action-arity`、`event-arity`、`guard-arity`、`actor-arity`                                      | 调用的参数数量不符。`raise` 和 `emit` 按事件声明检查。                                   |
| `action-argument-type`、`event-argument-type`、`constructor-argument-type`                       | 检查报错处的直接接收者。`log(Box(x))` 中传给 `Box` 的 `x` 类型不对时，先检查构造器参数。 |
| `action-reads-old-value`                                                                         | 警告。动作读取同次 `assign` 前的旧值。需要新值时，可在目标状态的 `entry` 中读取。        |
| `unknown-type`、`ambiguous-type`、`type-arity`                                                   | 确认类型拼写、可见声明和类型参数数量，例如 `Result<T, E>` 需要两个参数。                 |
| `unknown-field`、`unknown-event-field`、`value-type-mismatch`、`possibly-undefined`              | 核对接收者、事件来源及目标类型。可能缺值时先在当前臂证明其存在。                         |
| `non-exhaustive-match`、`non-exhaustive-choice`                                                  | 在选择器处查看未覆盖情况。带条件的臂可能不命中，须显式设计其余路径。                     |
| `duplicate-match-arm`、`duplicate-choice-arm`、`unreachable-match-arm`、`unreachable-choice-arm` | 核对重复模式以及前面的无条件覆盖或通配臂。                                               |
| `misplaced-rule-fallback`、`duplicate-rule-fallback`、`unreachable-rule-arm`                     | 警告。核对策略和 `_` 的次序，避免分支被遮住。                                            |

## 按文件检查宿主契约

要在保存前检查单机与宿主约定是否一致，在工作区文件夹的 `.vscode/settings.json` 中设置 `statechart.hostContracts`。默认值是 `[]`，只做原有的语言检查。每项写一个文件和一份 [HostContract](LIVE-MACHINE.md#在安装前检查应用契约) 的静态字段。语言服务不加载配置指定的模块，不调用业务回调。

例如，在 `models/policy.sc` 中定义动作。

```sc
machine Policy {
  actions { save(value: number) }
  initial Ready
  final Ready
}
```

在同一工作区文件夹中要求 `save` 接收一个数，禁止额外的动作。

```json
{
  "statechart.hostContracts": [
    {
      "file": "models/policy.sc",
      "contract": {
        "machineName": "Policy",
        "initial": "Ready",
        "actions": {
          "save": { "input": [{ "name": "value", "type": "number" }] }
        },
        "exact": true
      }
    }
  ]
}
```

把 `value` 的类型改为 `string`，未保存时即可在该类型处看到 `host-slot`。撤销后诊断消失。修改设置也会重新检查已打开的模型。删除对应项即可停用。空对象 `"contract": {}` 仍要求文件自包含且恰好有一台机器。

- `file` 用文件夹内的相对路径，按大小写精确匹配，目录用 `/` 分隔。不能写绝对路径、`.`、`..`、通配符或反斜杠。同一文件只能列一次。多根工作区分别读取文件夹设置，嵌套时选最内层。只打开单个文件、文件位于所有根目录之外或未列入设置时，保留原有的语言检查。
- 编辑器只做静态检查。若条目含 `scenarios`（包括空数组），该条目整份停用，模型开头的 `host-contract-config` 会标出 `statechart.hostContracts[0].contract.scenarios` 等设置路径。其他条目和普通语言诊断不受影响。移除该字段即可恢复静态检查。请在进程内把完整契约传给 `validateStatechartSource` 检查[离线场景](LIVE-MACHINE.md#在绑定前检查启动决策与复位)。
- 先检查同目录模块。没有语言错误时，再对选中的当前文本执行与 `validateStatechartSource(text, { contract })` 相同的静态校验，沿用进程内的错误码、消息和位置。若依赖其他文件提供类型，模块检查可能通过，单机校验仍会报告 `unknown-type`。跨文件模型应保留模块检查，避免把它当作独立单机配置。
- `host-contract-config` 在模型开头报告配置结构错误，消息中的 `statechart.hostContracts[0].contract.actions.save.input[0].type` 等路径指向设置项，数组从 0 计数。无法识别文件路径的条目会在该文件夹打开的模型中提示，其他可用项仍生效。类型表达式语法错误沿用 `host-signature`，定位到模型中的对应声明。
- 其他 LSP 客户端应在初始化中提供 `workspaceFolders` 或单根 `rootUri`，声明 `workspace.configuration`，并为 `workspace/configuration` 请求返回与 `items` 顺序一致的值。服务用工作区文件夹 URI 作 `scopeUri` 读取 `statechart.hostContracts`。配置变更发送 `workspace/didChangeConfiguration`，允许 `settings` 为 `null`。文件夹增删发送 `workspace/didChangeWorkspaceFolders`。不支持按作用域取配置的客户端继续使用普通语言诊断。

## 快速修复

在问题处按 `Ctrl+.` 查看可用的操作。对 `unknown-type`，若唯一拼写建议能解析到确定的类型，可将 `strng` 改为 `string`。出现同样接近的第二个名字、改后仍缺类型参数或引入自引用时，不提供此操作。共享声明出错请到原文件修改。

在 `on OPEN [event.generation == ctx.generation] -> Ready` 的 `==` 上收到 `transition-guard-comparison` 时，若两个字段都声明为 `number`，可选 **Extract comparison into predicate 'same'**。编辑器在本机 `initial` 前添加 `predicate same(a: number, b: number) { a == b }`，原守卫改为 `[same(event.generation, ctx.generation)]`。实参保持从左到右的顺序。参见[纯谓词](DSL-SYNTAX.md#纯谓词)。

该操作只处理单个事件上独立的两字段比较。两端分别是 `event` 和 `ctx` 的直接字段，都显式声明为同一种 `number`、`string` 或 `boolean`。布尔值仅支持 `==` 和 `!=`。多个触发器、嵌套字段、别名、组合条件、候选名称在本机已使用或另有错误时，请手动提取。注释和已有宿主守卫、规则表保持原样。

对零参名义错误，`constructor-parentheses` 和 `pattern-parentheses` 可将值或明确的构造器模式 `Timeout` 改为 `Timeout()`。编辑器不补实参、默认值或业务分支。

编辑器按当前同目录文件和未保存内容在内存中预检。诊断过期、缓冲仍在重建、修复后仍有目标诊断、出现新错误或无关引用的绑定发生变化时，不返回该编辑。遇到语法恢复不完整的情况，先补全语句，再查看修复。

旧 Actor 或 `first` 规则子句出现 `legacy-failure` 时，可把 `failure` 改为 `fails`。`legacy-pattern-where` 可将模式后的 `where` 改为 `if`。只替换诊断对应的单词，保留状态精化 `where { ... }`、普通标识符、字符串和注释。

当 `error Timeout` 在当前作用域可见时，选中 `Result.Err(Timeout)` 中的 `Timeout`，使用「快速修复」查看建议。未读取该绑定时，可选 `_` 忽略任意载荷。编辑器还会用当前模块预检 `Timeout()`，若只匹配超时会造成类型冲突或遗漏其他分支，就不提供此选项。已读取时仅提供重命名，连同这一绑定的引用一起修改。

## 数值与规则分臂

升级旧规则时，遇到 `missing-rule-arm-separator`，在边界唯一且补齐后可完整解析时，可逐处使用快速修复插入 `|`。有歧义时请先确认下一条件的起点，再手动补 `|`。例如 `ctx.n > 0 => ctx.n | -1 == ctx.n => 2 _ => 0` 把 `-1` 留给下一条件。普通带值表的首臂和兜底 `_` 前可省略竖线。可选事件表的 `Some` / `None` 从第二臂开始都须写 `|`，无箭头的 `count` 也会提示漏写的竖线。详见[分臂迁移](DSL-SYNTAX.md#带值规则的分臂迁移)。

`division-by-zero` 表示除数可静态确定为零。对依赖输入的除数，用条件或分支 `if` 先排除零，再在命中后计算。运行时错误见[有限数与求值错误](SEMANTICS.md#有限数与求值错误)。

## 转移守卫

输入 `on A | `、`event: ` 或 `event: Option<` 可补全尚未列出的公开和内部事件，包括编辑列表中间时排除右侧已有的事件。`raise ` 只列内部事件，`emit ` 只列对外事件。若宿主动作也叫 `raise` 或 `emit`，动作列表会分开展示裸动作和完整事件操作，例如 `raise` 和 `raise TICK`。每个事件名独立支持跳转、引用与安全重命名。若 `event.id` 同时指向多个事件的同名字段，编辑器会拒绝只重命名其中一个字段。

输入 `on RETRY [` 后可补全本机纯谓词、`guard`、`!`、`not`、左括号和 `ruleset`。内建 `toBe` 仅在守卫叶子提供补全，使用 `function.defaultLibrary` 高亮，悬停可查签名和限制，无定义或重命名目标。本机存在同名宿主时，输入 `guard ` 后再选宿主名称。纯谓词和形参支持高亮、悬停、定义、引用和安全重命名。输入 `and`、`or` 或 `not` 后同样可以补全 `ruleset`。任意深度的 `ruleset ` 之后仅建议无 `fails`、返回布尔值且覆盖完整的 `first` 规则。普通表要求 `_`，可选表要求无条件的有值覆盖臂和 `None`。即使宿主守卫与规则集同名，[跳转、查引用和重命名](../packages/statechart-compiler/tests/guard-editor.test.ts)也分别指向各自声明。

在 [BidWindow](../examples/models/features/optional-events.sc) 的 `Some(event)` 内，`event` 是新的只读绑定。对 `event.amount` 的 `event` 执行跳转或重命名，只会定位到本臂绑定。`Some(_)` 没有绑定，`event.` 提示的是外层 Option 的成员。

悬停在[退款审核](../examples/models/features/guard-defaults.sc)的 `guard fast` 上可看到参数、默认体和 `optional host override`。默认体中可补全形参、机级 `ctx.` 字段和纯谓词。重命名形参时会复查引用绑定，避免遮蔽原有的 `ctx` 读取。

## 调用结果分流

在 `invoke` 内输入 `onDone ->` 可补全 `match`，随后补全 `event.output`。`onError` 和未声明输出的子机不会推荐这种匹配。模式之后可补全 `if`，目标状态支持跳转与查找引用。编辑未保存的分支时，只有带条件的模式仍会触发覆盖错误。用例见[上下文补全测试](../packages/statechart-compiler/tests/completion-context.test.ts)与[路由校验测试](../packages/statechart-compiler/tests/routing-validation.test.ts)。

## 复现实验

在仓库根目录安装好依赖后，可用 `code apps/vscode` 单独打开扩展目录并按 F5。调试任务会重建编译器、语法和扩展。在新宿主打开 `examples/models/basics/traffic-light.sc`，在 `on NEXT` 的 `NEXT` 上按 F12，再改成未声明的事件检查诊断并撤销。客户端断点设在 `src/extension.ts`，服务端通过 IPC 在独立进程中运行。

在根目录用仓库固定的 Node 和 pnpm 运行。最后一条命令需要已安装的 VS Code 桌面程序，传入真正的 Electron 可执行文件路径。无图形会话的 Linux 可用 `xvfb-run -a` 启动最后一条命令。Windows 对应 `Code.exe`，未在 Windows 或 macOS 实测。

```sh
pnpm install --frozen-lockfile
pnpm --dir apps/vscode run vsix
unzip -l apps/vscode/stateclause.vsix
node scripts/smoke-vscode.mjs /opt/VSCode-linux-x64/code
```

[启动脚本](../scripts/smoke-vscode.mjs)创建临时用户和扩展目录。先以开发扩展打开未信任的双根工作区，再向另一空目录安装 VSIX，在仓库外打开单个文件，重载窗口后重新验证激活、诊断与导航。探针核对实际扩展路径，避免开发副本代替安装包。Linux 还按父进程、服务路径和 IPC 客户端编号定位本次测试的子进程，模拟异常退出并验证重启、导航与退出清理。桌面验收独立于日常 `verify`，后者构建两份入口并检查打包边界。

## 上游对照

```sh
tmp=$(mktemp -d)
curl -fsSL https://registry.npmjs.org/generator-langium/-/generator-langium-4.5.0.tgz | tar -xz -C "$tmp"
ls "$tmp/package/templates/packages/extension"
```

核对 [generator-langium 4.5.0 模板](https://github.com/eclipse-langium/langium/tree/dc0cf2be7698ee6ad3e5c6f80c74886c212687ac/packages/generator-langium/templates/packages/extension)的清单、语言配置、两个 main.ts 和 esbuild.mjs。另见 VS Code 官方[语言服务指南](https://code.visualstudio.com/api/language-extensions/language-server-extension-guide)、[打包指南](https://code.visualstudio.com/api/working-with-extensions/bundling-extension)和[扩展测试指南](https://code.visualstudio.com/api/working-with-extensions/testing-extension)。

| 事项 | 模板                                            | 本仓实现与实证                                                                                                                                                                                                                               |
| ---- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 宿主 | VS Code ^1.123.0，vscode-languageclient ~12.0.0 | 清单声明 ^1.150.0，类型使用 1.150.0，vscode-languageclient 12.0.0，vscode-languageserver 11.0.2。实测 Linux x64 VS Code 1.150.0 和 1.151.1，宿主 Node 24.22.3，满足 Langium 4.5.0 的 ^22.22.2、^24.15.0 或 >=26。仓库开发使用 Node 26.15.0。 |
| 启动 | run/debug 均用 IPC，等待 start，停用时 stop     | 用扩展绝对路径定位服务，单客户端启动和释放。保留 CLI 的 stdio 隔离验证。服务端沿用编译器公开 ./lsp 入口，不另建语言实现。                                                                                                                    |
| 打包 | esbuild 双 CJS 入口，外置 vscode                | Vite+ 与 Rolldown 将客户端打为 CJS，服务为 ESM。沿用 esbuild 安装脚本禁用策略。仅客户端可外置 vscode，另允许 Node 内建模块。直接复制未合并的编译器入口会遗漏相对模块。                                                                       |
| 资源 | 复制 TextMate，提供括号与注释                   | 使用编译器清单定位同次生成的 TextMate。VSIX 包含两个入口、语法、语言配置、清单、说明、许可和两项 VSIX 元数据，无 node_modules、源码映射或工作区链接。                                                                                        |
| 关联 | 按语言 ID 和任意 scheme 匹配                    | 只匹配 statechart 和 file。用户指定 foreign.sc 为 plaintext 时不显示 StateClause 诊断。同目录索引仍按扩展名读取，混用语言请分目录。                                                                                                          |

配置文件最初使用 .ts，按 CJS 加载后无法使用 import.meta.resolve，改用 .mts。只指定客户端包名曾使 vscode-languageclient/node 留在产物中，改为明确打包子路径并在构建时检查外部导入和额外分块。

## 宿主行为

- [宿主契约探针](../scripts/vscode-host-contracts.cjs)在未信任的双根工作区为同名文件设置不同契约，检查动作签名、初态和坏配置的定位。修改未保存的参数类型，撤销后确认磁盘不变，最后删除两边设置并检查诊断清除。
- [分词回归](../packages/statechart-compiler/tests/textmate.test.ts)通过 `vscode-textmate/wasm` 对照示例语法树检查名称范围。桌面探针对照 2026 深浅主题和 Dark+、Light+，检查类型、变体、机器和字段的词法作用域与实际主题样式，再验证各段语义标记。
- 在包含旧子句的文件中，TextMate 将 `fails` 标为关键字。语义高亮将同名 Actor 标为函数声明，将旧子句 `failure` 标为弃用关键字。实测在未保存文本中分别应用旧子句、模式守卫和规则臂分隔符三种修复，确认诊断消失、磁盘文件不变。测试调用 VS Code 内部的 `_workbench.captureSyntaxTokens`，升级宿主时应核对该命令。
- 对探针中的 `on GO`，跳转返回事件声明，查找引用和重命名覆盖声明、转移、必选与可选事件域。悬停显示 `event GO`，范围只覆盖 `GO`。另核对子机和上下文字段的补全，以及 `PaymentFlow` 的两处调用、子机输入、跨文件类型、同名变体与字段。在未保存的缓冲区中应用重命名后，分别核对 `Flow.Accepted` 和根状态 `Accepted` 的定义。
- 补全探针在未保存的调用方保留末尾的点号，在同目录类型文件把 `city` 暂改为 `town` 再放弃编辑。开发宿主、安装版和窗口重载后均检查候选随之更新和恢复，两个磁盘文件保持原样。
- 诊断探针检查动作实参、类型和分支覆盖的错误码与范围，实际应用类型拼写、两种零参错误修复和守卫比较提取。另验证本机同名宿主会阻止自动提取。未保存的 `Ticker` 声明让 `Ticke` 的建议产生歧义，撤销后才恢复 `Ticket` 修复。
- 格式化探针在未保存的文本中检查行尾注释、多行注释和模式绑定，第二次请求应无编辑。开发宿主还会打开全部模型、打包夹具与独立 Skill 示例的临时副本，立即格式化后再次请求。[模块回归](../packages/statechart-compiler/tests/formatter-models.test.ts)重解析前后文本，对照语法树、每个词元的符号目标和诊断。
- 同时打开 checkout.sc 和 payment.sc，等待符号返回，再在未保存的 payment.sc 中改名 PaymentFlow，验证 checkout.sc 报错并在撤销后清除。第二个根目录包含空格和中文，测试新增类型、未保存改名、撤销并关闭、移至其他根、移回和删除。切换为纯文本会触发文档关闭并清理诊断。关闭标签页时编辑器可能暂时保留缓冲区。
