---
id: DRAFT-11
title: 裁定 VS Code 中跨文件子机名称的定义跳转和引用范围
status: Draft
assignee: []
created_date: '2026-12-23T05:04:05Z'
labels:
  - vscode
  - lsp
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
来自 TASK-53 独立审查。编译器 statechart.langium 的 child=Identifier 保留字符串。对 VSIX 中 dist/server.mjs 使用 --node-ipc 打开 examples/models/checkout 两个文件。零基 28:22 的 PaymentFlow 定义跳转返回 null，24:9 的 APPROVE 可跳转至事件定义。不能由事件导航推断子机名可导航。

已验证绕法为打开 payment.sc 通过文档符号定位 PaymentFlow，位置 0:8–19。桌面首版保留既有 LSP 能力，无需改变 DSL 或模块解析。

需裁定仅增加 DefinitionProvider，还是连同引用、重命名一并建模。建议先比较模块同名冲突、跨目录隔离、未保存变更、错误恢复和关闭回滚，再选择最小兼容实现。验收用真实扩展宿主和安装包复跑以上位置。
<!-- SECTION:DESCRIPTION:END -->
