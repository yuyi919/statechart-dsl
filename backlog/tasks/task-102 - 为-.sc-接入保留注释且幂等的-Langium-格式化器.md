---
id: TASK-102
title: 为 .sc 接入保留注释且幂等的 Langium 格式化器
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T06:50:55Z'
updated_date: '2026-12-29T19:04:57Z'
labels:
  - lsp
  - vscode
  - langium
dependencies: []
references:
  - TASK-88
  - packages/statechart-compiler/src/language/statechart-module.ts
documentation:
  - docs/VSCODE.md
  - .agents/skills/langium-dsl-engineering/SKILL.md
priority: medium
type: feature
ordinal: 106000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-88 后续建议顺序第 3 项。先确定排版示例并评审，再通过 AbstractFormatter 提供文档格式化。限已有语法的空白与排版，保持模型语义、绑定和执行顺序。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 用对照样例约定行尾与独立注释、相邻无分隔符声明、嵌套缩进、规则臂前缀与对齐方式，明确空行及换行规则。
- [x] #2 在 StatechartModule 注册 AbstractFormatter 实现，覆盖代表性单文件和同目录模块。首次格式化后再请求无编辑，保留注释内容、相对位置及所有非空白 token。
- [x] #3 对输入与输出重解析，忽略源位置后 AST 结构等价，符号目标与诊断语义一致。对词法或语法恢复态、未写完的声明和分支不做不安全编辑。
- [x] #4 用 langium/test 覆盖排版、幂等和恢复态，并在 VS Code 未保存文档复验。同步工程 Skill 和扩展使用说明。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 对照 OrderFlow、可选事件表与狼人杀模块，先用输入和预期输出约定注释锚点、声明与规则臂对齐、空行、续行、缩进和换行。检查上下文同名词与嵌套定界符。
2. 在 StatechartModule 注册 Langium AbstractFormatter。文档和选区只改 CST 叶子间空白，保留注释正文与相对归属，词法或解析恢复态整篇不编辑。限编辑器格式化，不加 CLI 或语言特性。
3. 以 langium/test 和同目录模块断言新语法、幂等、恢复、非空白 token 及注释位置。重解析 47 份样例，比较 AST、原生及自定义符号目标与诊断。用真实 VS Code 未保存缓冲和隔离安装包复测。
4. 同步扩展手册、项目 Langium Skill、Changeset，执行专项、build:packages、verify、check-generated、check:pack，回读验收记录，推送待复核。

5. 复核收口。复现从第 0 列选择一行时缩进未修正的问题。只裁出选区内的行首空白，验证 LF、CRLF、缺缩进和选区边界，重跑模型、LSP、VS Code 与全仓验证后合入主干。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
在 docs/VSCODE.md 先写 Inbox 对照样例并校验两份输入。Langium 的 expectFormatting 直接读取该样例。首版曾合并手写换行，复看 DayPhase 和 WerewolfGame 后保留分组、守卫、参数和表达式续行，跨行 invoke 表头不增加子块深度。tags 既可作为状态名，也可以引出标签，按语法身份换行。

实现 AbstractFormatter 并注册到 StatechartModule。用 AST 标记边界，按 CST 原序只改词元之间的空白。保留注释正文及两侧同行关系，保留字符串、既有分臂符、空行分组和 LF / CRLF。选区继承外围缩进并限制编辑范围。词法或语法恢复态、过期文本不提供编辑。

专项 12 文件 222 项通过。对 git 跟踪的 47 个模型按原目录重建两套工作区，43 份首轮产生 540 处编辑，二次请求全部零编辑。17459 个词元（含 47 个注释）、AST、902 条原生引用、4911 个含声明的编辑器符号定位和 2 条已有诊断一致。另用临时脚本对每份模型注入 8 组空白或注释，共 376 份输入，覆盖 63072 个注释，重解析与二次幂等全部通过。

真实桌面复验发现首次 didOpen 与同目录文件发现并行，Langium 按 URI 等待解析时可能返回 -32802，导致立即格式化无编辑、第二次才收到修改。安装版重载还观察到一次原有文档符号等待超时。对照独立 LSP 连续发送 didOpen 与请求，旧门槛下 formatting 和 documentSymbol 各 64/64 次取消，改用 WorkspaceState.Parsed 后各 64/64 次读取未保存内容成功，格式化后的再次请求全部零编辑。隔离装包冒烟覆盖两种请求。

Linux x64 VS Code 1.151.1（宿主 Node 24.22.3）开发、VSIX 安装及重载均通过。各自对未保存探针应用 25 处编辑，检查注释、绑定跳转、幂等、残缺输入与磁盘不变。开发宿主对全部 47 份临时副本打开即请求，43 份有编辑，应用后 47 份均无错误且再请求零编辑。未延长宿主等待时间。

pnpm run build:packages、pnpm run verify（34/34 步，134 文件 1574 项测试）、node scripts/check-generated.mjs 和 pnpm run check:pack 全通过。编译器 tarball 共 175 文件、291951 字节，无 workspace / catalog 协议残留，隔离安装后 CLI、别名、Node、浏览器、LSP、MCP 均通过。额外抽取文档中的 42 个 .sc 代码块，31 段可解析文本按空格与制表符分别格式化后均幂等，另 11 段片段或反例不产生编辑。

20297f2 审查收口。LF 多余缩进与 CRLF 零缩进均先复现失败，再将跨选区起点的换行编辑裁为行首缩进。保留上一行的行尾空白和换行符。补测行中起选、已正确缩进与二次零编辑。专项 3 文件 29 项通过，另用 360 组选区组合核对代码和注释、制表符和空格。Linux x64 VS Code 1.151.1 开发、独立安装、重载均实际执行单行选区命令通过，47 个模型重测通过。首次双进程 verify 中 numeric-live 单项超出 5 秒，独跑该文件 10/10，原用例 3.64 秒。未改超时，串行 verify 34/34 步、134 文件 1576 项通过。build:packages、check:pack 及隔离安装通过，无额外生成物变更。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
完成 LSP 文档与选区格式化，保留注释锚点、已有分支分隔符及非空白词元。修复同目录索引期间打开即请求格式化或文档符号被取消的问题。47 个原始样例经重解析和桌面宿主复验，第二轮均零编辑，AST、绑定和诊断等价。格式约定及可运行对照样例见 docs/VSCODE.md，已同步扩展说明、Langium 工程 Skill 和 Changeset。仅改编辑体验，无语法或运行时变更，不迁移或新增 .sc 示例，不新增 CLI 命令。

按审查要求修正从第 0 列起选的首行缩进，手册和桌面回归同步。
<!-- SECTION:FINAL_SUMMARY:END -->
