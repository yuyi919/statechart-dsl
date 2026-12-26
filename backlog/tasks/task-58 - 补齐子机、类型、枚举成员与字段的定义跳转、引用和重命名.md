---
id: TASK-58
title: 补齐子机、类型、枚举成员与字段的定义跳转、引用和重命名
status: Done
assignee:
  - '@codex'
created_date: '2026-12-23T05:04:05Z'
updated_date: '2026-12-26T17:00:08Z'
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
- [x] #1 同目录跨文件子机与类型支持定义跳转、查找所有引用和从声明或引用处重命名，覆盖未保存编辑、回滚与跨目录隔离。
- [x] #2 按所属 data 区分同名枚举成员，覆盖声明、限定或可解析的简写构造、成员访问和匹配模式，双向查找引用并随重命名更新。
- [x] #3 按接收者类型关联字段声明与访问，包括嵌套路径、上下文、事件、记录、载荷、解构和子机输入，区分其他同名字段、字符串和注释。
- [x] #4 保留限定路径和原有绑定，验证 Flow.Pending 重命名不能跳到另一同名目标。遇到歧义或冲突拒绝不安全的编辑。
- [x] #5 补充 LSP 及真实 VSIX 扩展宿主的正反例，验证编辑后可重新解析且引用目标不变。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 用同目录、跨目录和真实 VSIX 复现子机等非交叉引用标识符的导航缺口，核对现有重命名行为。
2. 复用当前文档、模块及类型信息，依次补齐子机和具名类型、ADT 成员与模式绑定、按接收者解析的字段。保留原有交叉引用，拒绝冲突与有歧义的修改。
3. 验证未保存更改与关闭回滚、跨文件编辑结果和重新解析后的目标，更新 VS Code 说明，复跑扩展宿主、打包产物和全量验证。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
原 DRAFT-11。维护者决定下期处理，非本次合并门槛。a61ef65 上子机调用处 F12 无结果，从声明 F2 会遗漏调用。可先在 payment.sc 用文档符号定位，手工逐处核对更名并保留限定路径。枚举成员与字段访问是下期重点。

在 4957bde 的开发宿主、独立 VSIX 和重载窗口中复现 PaymentFlow 定义数 0。旧版从 Flow.Pending 重命名会把整段替换为 Accepted，静默指向根状态。先写失败用例，再按声明身份关联路径的每个词。改名预览重新校验同目录的当前缓冲区，对比改名前后所有词的声明目标，也核对未编辑的引用。歧义、捕获、字符串判别键和已知 v6 生成名冲突均拒绝。裸 Good 或 Bad(1) 经 CLI 确认为非法 ADT 用法，不猜测所属类型。零参 Outcome.Good、具名 Newtype 和名义错误构造均有正例。

真实 VS Code 1.151.1（Linux，Node 24.22.3）的开发双根、安装和重载均返回 1 处 PaymentFlow 定义。验证两次调用、同名成员与嵌套字段、未保存缓冲区应用及回滚、限定前缀、语言服务重启。隔离安装包的 stdio LSP 另验关闭后恢复磁盘定义及含加号的 URI。

独立扫描 examples/models 和 skills/stateclause/examples 的 8 个模块共 30 个模型文件。核对 1,718 个有定义的位置、3,436 次引用查询、679 个声明的改名。674 个通过，5 个因事件判别字符串拒绝。按模块应用 1,706 处编辑并重建，引用目标均未变化，0 Error，保留原有 2 处 Warning。最终隔离检出 build:packages、verify（105 个文件，共 1,103 项，含符号专项 27 项）、check-generated 通过。

手写模型的默认值构造、判别键、Pick / Omit 和 v6 生成名等诊断时机另见 DRAFT-12。已用实际类型及字段名、避开生成名并严格编译生成物验证绕法。未改变 DSL 接受边界。

3d2c164 的 VSIX 实装复验见 DRAFT-24。关联为 plaintext 的同目录 .sc 仍参与重命名预检，可能阻止操作或进入编辑预览。分目录可隔离。 在 Linux x64 VS Code 1.150.0 和 1.151.1 的隔离配置中均通过开发宿主、安装重载、跨文件符号、混合守卫和多事件实测。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
同目录子机、类型、ADT 变体、绑定和字段可从声明或用法跳转、查引用并安全重命名。明确保留路径前缀、拒绝不完整编辑和跨目录隔离，补齐符号回归、打包 LSP 与真实宿主测试，更新扩展指引。外部宿主、配置、字符串与注释仍需人工核对。
<!-- SECTION:FINAL_SUMMARY:END -->
