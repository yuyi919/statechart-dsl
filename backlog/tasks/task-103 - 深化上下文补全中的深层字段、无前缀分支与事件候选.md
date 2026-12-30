---
id: TASK-103
title: 深化上下文补全中的深层字段、无前缀分支与事件候选
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T06:50:56Z'
updated_date: '2026-12-30T06:26:46Z'
labels:
  - lsp
  - vscode
  - langium
dependencies: []
references:
  - TASK-88
  - packages/statechart-compiler/src/language/statechart-completion.ts
  - packages/statechart-compiler/tests/completion.test.ts
documentation:
  - docs/VSCODE.md
  - .agents/skills/langium-dsl-engineering/SKILL.md
priority: medium
type: enhancement
ordinal: 105000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-88 后续建议顺序第 2 项。当前已有路径根的首层成员及显式类型前缀的变体候选。沿已有接收者类型与局部作用域补全，复用符号解析，不扩展 .sc 文法或类型规则。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 覆盖 ctx、event、input、facts 的深层路径，按接收者类型和同目录别名给出可达成员。未知或不完整路径不猜测，替换中间段不吞前后点号。
- [x] #2 在未写类型前缀的 match 分支按被匹配类型提供合法变体，区分同名声明。补全落地可重新解析，已支持的限定名候选保留。
- [x] #3 验证多事件共有字段与已证明收窄后的专用字段，证明不跨分支泄漏。区分 raise / emit 事件与同名无参动作，候选和插入文本对应正确命名空间。
- [x] #4 用 langium/test 覆盖光标位置、编辑范围、去重及恢复态，在 VS Code 复验未保存的同目录变更，更新补全说明。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 用真实 Langium 补全请求复现深层字段空结果、分支混入上下文词及同名动作干扰 raise / emit。先补最小失败用例，核对编辑范围与插入后解析。
2. 复用现有模块、符号及 ValueTypes 解析。按光标逐段投影 ctx / input / event / facts 和词法绑定，限制可见域、共用字段与同臂证明。保留部分输入、跨文件隔离及未保存编辑。
3. 依 match / choice / is / 可选事件臂的实际类型提供模式。无前缀时补入合法限定名与必要载荷。隔离 on、事件槽、raise、emit 和同名宿主动作，过滤遮蔽和不合法上下文词。
4. 更新 VS Code 手册、工程 Skill 和 Changeset。用真实桌面、未保存同目录缓冲、专项与全量 verify、build:packages、check-generated 和 check:pack 验收，推送独立分支待复核。

合入前复核。先复现 raise / emit 恢复态实参带前缀的编辑范围、Option.Some 闭合后的候选及业务事件经 choice 传递的字段。验证部分词和错误后缀、混合触发器、宿主候选与真实编辑。通过全量验证后合入主干。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
复现并补测深层字段、限定与无前缀模式、事件实参、同名动作及触发器的恢复态。复用符号和类型投影，按消费者事件域投影 facts 复制链。只沿当前臂已成立的合取条件收窄。保留 ADR 0026 的 Some(event) 绑定边界。对 EOF 仅在状态区已开始时复用前面完整声明的推断结果。

在 47 个受版本控制的 .sc 文件上发出 3,177 次临时补全请求，未见异常、重复标签或越界编辑。643 处点号成员分别删名和替换后缀，均恢复原候选，中段编辑可还原原文。在光标处截断整份文件时命中 639/643，余下 4 处的后置声明也被截去，符合未知声明不猜测的约束。

Linux x64 VS Code 1.151.1 开发宿主、安装 VSIX 及重载后实测，未保存的调用方停在末尾点号，同目录别名成员 city → town → city，验证候选更新与回滚、磁盘未写入。另核对作用域、分支插入、事件名与实参、发射动作，复测选区和 47 份模型格式化。专项 14 文件 304 项通过。 pnpm run build:packages、pnpm run verify（单 worker，34/34 步，135 个文件 1597 项）、node scripts/check-generated.mjs、pnpm run check:pack 通过。压缩包 179 文件 297828 字节，无工作区协议，隔离安装 CLI、别名、Node、浏览器、LSP 和 MCP 冒烟通过。

合入前复核。先复现未闭合 raise / emit 实参的 ci、ev 无候选和已闭合根替换留下后缀。按当前段恢复再整体替换，覆盖错字后缀、后续路径和模式绑定。Option.Some 右括号外不再提示事件实参。按维护者裁定，choice 选择器在纯业务来源下提示共有字段，臂内 event 仅提示合法 type，同名绑定按绑定类型。DRAFT-31 记录臂内 if、状态参数、assign 直读载荷校验失败，使用规则表选择时三处经事件域 facts 读取均通过，后续单独评估是否开放。

专项 66 项。Linux VS Code 1.151.1 开发宿主、安装 VSIX 及重载后实际应用不完整实参编辑，保留未保存同目录别名切换与关闭回滚，47 份模型格式化回归通过。pnpm run build:packages、verify（34/34 步，135 文件 1599 项）及 check:pack（179 文件 297981 字节，CLI、别名、Node、浏览器、LSP、MCP 隔离安装）通过，生成物无额外变动。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
完善深层成员、受作用域约束的分支、规则实参与事件补全。输入不完整时只替换当前路径段，保留两侧内容。同步手册、扩展说明、工程 Skill 和 Changeset。复验全部 AC，未改变语言与执行语义，沿用既有示例，无需迁移或新增 .sc。choice 臂的直接载荷访问按维护者裁定留 DRAFT-31。
<!-- SECTION:FINAL_SUMMARY:END -->
