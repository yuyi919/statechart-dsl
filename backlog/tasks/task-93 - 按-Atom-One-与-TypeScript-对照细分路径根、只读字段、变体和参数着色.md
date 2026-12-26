---
id: TASK-93
title: 按 Atom One 与 TypeScript 对照细分路径根、只读字段、变体和参数着色
status: Done
assignee: []
created_date: '2026-12-26T19:02:40Z'
updated_date: '2026-12-26T19:29:42Z'
labels:
  - lsp
  - vscode
  - highlighting
dependencies: []
ordinal: 95000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
承接 TASK-92 的主题反馈。按名字在当前位置的语法角色区分限定根、可变与只读数据、变体类型与构造，以及各类签名参数。只改编辑器体验，保留显式关闭语义与主题自定义。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 路径根、只读字段、参数、ADT 声明与匹配、值构造按角色着色，保留同名绑定与限定路径语义。
- [x] #2 真实 Atom One 下和 TypeScript 实测对照，覆盖主题默认、显式开关、TextMate 回退与 VSIX。
- [x] #3 补齐语义与分词回归和使用说明，通过工程验证并记录实际限制。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
先核对语言边界并在隔离 VS Code 中记录 Atom One 与 TypeScript 基线。写失败测试后调整 LSP 标准令牌与生成的 TextMate 规则，必要时仅给 statechart 映射作用域。复测安装包、示例与桌面，回读任务。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
实装 akamud Atom One Dark / Light 2.3.0。旧版在默认深色下把 ctx.row.price 三段和 Ready 的声明、匹配、构造都画成红色。新版依次是关键字紫、成员红、常量橙，Ready 的声明与模式用类型金，构造用函数蓝，签名参数跟随 TS 灰。TS 的 super 在该主题也是红色，路径根按关键字处理。仅映射 statechart，未覆盖用户设置。

LSP 与 TextMate 新断言先在旧版复现，回归含构造与匹配、同名 input ADT / 参数 / 局部变量、分支右侧再构造、跨行和嵌套。扫描 38 份示例，核对 961 处路径根、467 处参数声明与使用、381 处事件、54 处变体声明。VS Code 1.151.1 隔离安装 0.1.1 后原地升级 0.1.2，9 套主题 × 默认 / 开 / 关，另测两套 Atom One 的 [statechart] 局部开启，共 29 组 × 39 个位置实色对照。验证 TS 参照和自定义颜色互不影响。

VS Code 1.150.0 / 1.151.1 均通过开发、安装、重载、未保存编辑、语言服务重启验收。桌面命令在诊断已可见时偶现首轮只拿到其他扩展的操作，同文档版本重查能拿到唯一工作区编辑。探针按现有有界等待复查并锁定版本，保留唯一性与修改结果断言，未更改 Quick Fix 实现。专项 9 文件 135 测试，pnpm run build:packages 与 pnpm run verify 通过（115 文件，1192 测试）。重复执行 TextMate 扩展脚本无漂移，VSIX 内服务、客户端与语法均逐字节核对。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
按当前用途区分路径根、参数、可赋值与只读字段、变体和构造，交付本地 VSIX 0.1.2。只读描述 .sc 内的写入边界。Atom One 默认用 TextMate，遇到小写无参变体或同名遮蔽时，按 docs/VSCODE.md 只为 [statechart] 开启语义高亮。未变更文法、执行语义或其他语言配色。
<!-- SECTION:FINAL_SUMMARY:END -->
