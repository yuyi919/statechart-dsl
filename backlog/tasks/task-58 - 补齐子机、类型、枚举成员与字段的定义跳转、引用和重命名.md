---
id: TASK-58
title: 补齐子机、类型、枚举成员与字段的定义跳转、引用和重命名
status: To Do
assignee: []
created_date: '2026-12-23T05:04:05Z'
updated_date: '2026-12-23T07:07:43Z'
labels:
  - vscode
  - lsp
dependencies: []
references:
  - examples/models/checkout/checkout.sc
  - examples/models/checkout/payment.sc
documentation:
  - docs/VSCODE.md
type: enhancement
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
来自 TASK-53 独立审查。编译器 statechart.langium 的 child=Identifier 保留字符串。对 VSIX 中 dist/server.mjs 使用 --node-ipc 打开 examples/models/checkout 两个文件。零基 28:22 的 PaymentFlow 定义跳转返回 null，24:9 的 APPROVE 可跳转至事件定义。不能由事件导航推断子机名可导航。

已验证绕法为打开 payment.sc 通过文档符号定位 PaymentFlow，位置 0:8–19。桌面首版保留既有 LSP 能力，无需改变 DSL 或模块解析。

下期范围
统一补齐子机、类型、枚举成员与字段访问的定义、引用和重命名，重点覆盖 data 变体、字段读写和匹配绑定。编辑时只调整目标符号及其实际引用，保留限定符，核对同名冲突、跨目录隔离、错误恢复、未保存变更与关闭回滚。用真实扩展宿主和安装包复跑。此项不阻塞当前合并。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 同目录跨文件子机与类型支持定义跳转、查找所有引用和从声明或引用处重命名，覆盖未保存编辑、回滚与跨目录隔离。
- [ ] #2 按所属 data 区分同名枚举成员，覆盖声明、限定或可解析的简写构造、成员访问和匹配模式，双向查找引用并随重命名更新。
- [ ] #3 按接收者类型关联字段声明与访问，包括嵌套路径、上下文、事件、记录、载荷、解构和子机输入，区分其他同名字段、字符串和注释。
- [ ] #4 保留限定路径和原有绑定，验证 Flow.Pending 重命名不能跳到另一同名目标。遇到歧义或冲突拒绝不安全的编辑。
- [ ] #5 补充 LSP 及真实 VSIX 扩展宿主的正反例，验证编辑后可重新解析且引用目标不变。
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
原 DRAFT-11。维护者决定下期处理，非本次合并门槛。a61ef65 上子机调用处 F12 无结果，从声明 F2 会遗漏调用。可先在 payment.sc 用文档符号定位，手工逐处核对更名并保留限定路径。枚举成员与字段访问是下期重点。
<!-- SECTION:NOTES:END -->
