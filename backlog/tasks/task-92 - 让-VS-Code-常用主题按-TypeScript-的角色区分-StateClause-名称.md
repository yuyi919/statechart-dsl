---
id: TASK-92
title: 让 VS Code 常用主题按 TypeScript 的角色区分 StateClause 名称
status: Done
assignee: []
created_date: '2026-12-26T18:06:08Z'
updated_date: '2026-12-26T18:38:27Z'
labels:
  - lsp
  - vscode
  - highlighting
dependencies: []
ordinal: 94000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
承接 TASK-88 的可见度反馈。对照 VS Code 真实主题，核对 type、data、变体、机器、成员与字段声明和使用位置。补齐缺失的 TextMate 基础着色及语义映射，保留用户主题与显式关闭设置。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 实测 VS Code 下名称声明与引用的主题着色，明确语义与词法回退边界。
- [x] #2 兼顾注释、字符串、上下文关键字、限定路径与编辑恢复，生成语法有回归验证。
- [x] #3 验收独立 VSIX，更新扩展使用指南并通过项目门禁。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
独立复核桌面主题的实色和 TypeScript 参照。先加 VS Code 和生成语法回归，再调整语言级语义映射与生成脚本。核对常见主题、关闭语义、高亮与业务语义不变，构建和试装 VSIX。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
6cee8ca。独立审查定位 2026 主题下属性与正文近色、禁用语义后名称无词法作用域。0.1.1 仅映射 statechart 的 property，补齐生成语法。真实 TextMate 分词核对两组示例 38 文件、808 个位置，含 39 台机器、20 个 ADT 和 54 个变体。补测跨行与注释、嵌套泛型、output 同名、未闭合参数。VS Code 1.150.0 与 1.151.1 均通过开发窗口、独立安装、重载、崩溃恢复。0.1.0 直接升级到 0.1.1 实测生效。1.151.1 的 7 主题 × 3 种语义开关 × 26 位置共 546 处取色与用户覆盖测试通过，TS 对照不受影响。

839b208 通过 pnpm run build:packages、pnpm run verify（115 文件、1187 测试）和 node scripts/check-generated.mjs。[Ubuntu 与 Windows CI](https://github.com/yuyi919/statechart-dsl/actions/runs/51990788575) 均通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
类型、机器、ADT 变体和字段按主题着色。传统 Visual Studio Dark 自身可能同色。关闭语义后，词法无法区分所有同形路径，例如小写 stage.open，可启用语义高亮。
<!-- SECTION:FINAL_SUMMARY:END -->
