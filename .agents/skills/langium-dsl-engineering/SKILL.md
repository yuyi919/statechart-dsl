---
name: langium-dsl-engineering
description: 开发或审查 StateClause 的 Langium 文法、链接与作用域、校验器、语言服务器或 VS Code 编辑体验时使用。
---

# StateClause 的 Langium 工程约定

## 先确定改动边界

- Langium 4.x API、依赖注入和测试工具查 [Langium 指南](../langium/SKILL.md)。
- 改变合法模型、关键字或执行语义前，走[语法与语义提案](../dsl-syntax-evolution/SKILL.md)。
- 纯编辑器改进保持 CLI 与浏览器接受的语言不变。先用最小 `.sc` 复现，再写回归。
- 下文源码均相对 [compiler 的语言目录](../../../packages/statechart-compiler/src/language/)，命令在仓库根执行。

## 文法与 LL(k)

- 在 `statechart.langium` 按匹配优先级排列 terminal。`Duration` 先于 `NUM`，`LEGACY_FAILURE` 先于 `ID`。
- 同测 `500ms`、`0.5`、`failure` 和 `failureCount`，核对词边界、注释、除号和动作分隔符。
- 依 [ADR 0008](../../../docs/adr/0008-reserved-names.md) 保持上下文词可作名称。逐槽位核对
  `Identifier`、`ActionName`、`PathSegment`、`PathTail`，特别是 `requires`、`facts`、`event.type`。
- 同一拼写既要测关键字也要测声明和引用。无分隔符块覆盖开头、中间、末尾与后一名称恰为可见类型。
- 先提取共享前缀再分支，如 `EventTransition` 共用事件列表，再进入 `EventTransitionBody`。
- 为相邻规则臂、括号和负号写最小反例，断言 AST 归属。避免靠调大 lookahead 掩盖消歧问题。
- 重复槽位用 `+=`，优先级与结合性按既有 `infers` 和 `left=current` 分层。
- 改完文法或 Langium 配置，运行 `pnpm exec vp run '@stateclause/compiler#langium:generate'`。
- 核对包内 `src/language/generated/*` 和 `syntaxes/statechart.tmLanguage.json`，两者均禁止手改。
  TextMate 的额外规则由 `scripts/extend-textmate.mjs` 在同一任务中生成。

## 作用域与模块

- 新增符号关系先评估 Langium Cross-Reference。`StatechartScopeProvider` 在本机限定
  守卫、动作、Actor 和规则集，不能让另一台机器的同名符号成为候选。
- `on` 的各个触发器可引用公开与内部事件。`raise` 只查 `internalEvents`，`emit` 只查 `emitted`。
- `initial` 只查直接子状态。`target` 按兄弟、当前直接子状态、从根起的限定路径和顶层名解析。
  平行状态的路径保留区域段。补全与导航必须遵守同一优先级。
- `collectExportedSymbols` 和 `collectLocalSymbols` 中禁止解引用，包括间接读取 `.ref`。
  此时索引尚未建立，只能读取语法结构和名称。
- `workspace/document-builder.ts` 的 `ModuleDocumentBuilder` 在 `IndexedReferences` 按 URI 父目录建模块。
  同目录变更触发重链接，词法或解析出错的缓冲区单独建索引，不向健康文件导出恢复节点。
- 工作区请求要等相应阶段发布。用 `tests/lsp/workspace-phase.test.ts` 覆盖通知期间到达的请求和取消，
  保留 `didOpen` 后立即请求格式化与文档符号的制品测试。
- 没有工作区文件夹时也要加载同目录 `.sc`。覆盖新建、删除、跨目录移动和同名冲突。
- `statechart-module.ts` 的 `onDidClose` 在写锁内复查是否重开，再按磁盘重载或移除文档。
  验证关闭未保存缓冲区会撤销临时导出，且不会抹掉刚重开的版本。

## 符号与编辑安全

- 字符串路径等自定义关系接入 `editor-symbols.ts`。用 `symbol-links.ts` 的 CST 叶节点建立
  声明身份与使用点映射，沿 `value-symbols.ts` 处理字段、模式绑定和遮蔽。
- 每种新引用同步维护定义、引用和重命名。按段验证 `Flow.Pending`、`Option.Some` 和嵌套字段。
- `symbol-rename.ts` 在独立工作区重解析当前模块的内存文本。`preservesBindings` 必须核对改名
  及未改名的引用。冲突、歧义、跨文件漏改或无法证明绑定不变时拒绝重命名。
- Hover 与高亮复用符号身份。文档重建后不要用旧 AST、缓存位置或全局同名搜索猜测声明。

## 诊断与 Quick Fix

- 业务校验在 `StatechartValidator` 及其委托中注册。新增或修改的每处 `accept(...)` 都要有
  稳定的 kebab-case `code`，精确指定节点、属性和必要的索引，测试级别、代码与范围。
- 检查 `lexerErrors` / `parserErrors`，为 partial AST 的缺失子节点和未链接引用留退路。
  仅对证据充分的局部结构给提示，避免将级联恢复错误当作业务错误。
- 解析恢复增强放入 `StatechartDocumentValidator`。参照 `missing-rule-arm-separator`，
  先验证修复后的解析结果，再抑制对应级联。必须保留无关错误。
- `StatechartCodeActions` 按诊断码分发，核对当前文本、版本、范围和服务端诊断。
  不凭客户端传回的 `data` 或消息生成编辑。异步预检后再次确认快照。
- 共享类型与子机签名转报保留原码。用同一源码核对 LSP、CLI 的级别和 UTF-16 范围。
- `quick-fix-preview.ts` 用当前目录缓冲验证候选，与 F2 共用 `editor-preview.ts`。确认目标诊断
  消失、未新增错误、无关绑定不变。拒绝歧义、脏缓冲失效和恢复不完整的修复，不补业务默认值。
- 实际应用编辑，覆盖类型拼写、零参错误、`ambiguous-error-binding`、旧子句和缺分臂符。

## LSP 注册与后续扩展

- 在 `statechart-module.ts` 的 `StatechartModule.lsp` 注册服务。定义与重命名分别使用
  `DefinitionProvider`、`RenameProvider`。`References` 和 `ScopeProvider` 在 `references` 下。
- `SemanticTokenProvider` 继承 `AbstractSemanticTokenProvider`。只用标准类型与修饰符，
  按 CST 叶节点逐段标记。注释、标点、真正的关键字交给 TextMate，旧子句单独标记弃用。
- 全量和范围高亮隔离每次请求的缓冲区。测试跨文档并发、取消再试、UTF-16 偏移和不重叠。
- `HoverProvider` 沿 F12 目标显示声明签名与注释，范围只含命中段。服务入口 `main.ts`
  对依赖跨文件索引的定义、补全、高亮和悬停等待 `IndexedReferences`。
- `CompletionProvider` 通过 `completion-names.ts` 按 CST 段限定编辑范围。`completion-values.ts`
  复用符号与类型投影，先看局部绑定，再看当前可见根。恢复态只读健康的同目录声明。
  模式覆盖、规则实参与事件候选分别见 `completion-patterns.ts`、`completion-rules.ts`、`completion-events.ts`。
  检查遮蔽、分支收窄、候选去重与插入后重解析，桌面复验未保存的跨文件变更。
- `CodeActionProvider` 随稳定诊断码增量扩展。对会改变模型含义的修复只给可选、可验证的建议。
- `lsp.Formatter` 使用 `StatechartFormatter`（`AbstractFormatter`）。依[排版约定](../../../docs/VSCODE.md#格式化)
  用 AST 判断声明和规则臂边界，只编辑 CST 叶节点间空白。保留注释正文、同行关系和现有 `|`。
  词法或解析恢复态不编辑。整篇或选区复验幂等，重解析核对 AST、引用目标与诊断。

## 验收

每项 Provider 改动配 `langium/test` 单测，通过实际注入的服务检查结果和范围。
至少覆盖合法输入、编辑中的截断输入和错误输入。涉及模块时增加同目录与异目录对照。

```sh
pnpm run build:packages
pnpm exec vp test run packages/statechart-compiler/tests/{editor-feedback,symbol-editor,completion,completion-context,diagnostic-codes,code-actions,error-binding,formatter,formatter-models,skill}.test.ts tests/docs-drift.test.ts
pnpm run verify
node scripts/check-generated.mjs
```

涉及高亮、未保存编辑或客户端接线时，按[桌面验收](../../../docs/VSCODE.md)验证 `apps/vscode`。
运行 `pnpm --dir apps/vscode run vsix`，再用 `node scripts/smoke-vscode.mjs /path/to/code`
检查开发宿主与独立安装包，记录实际版本、平台和未覆盖项。
