---
id: TASK-95
title: 将 null 和无参 ADT 变体按常量着色并验证引用身份
status: Done
assignee: []
created_date: '2026-12-26T19:53:18Z'
updated_date: '2026-12-26T20:13:19Z'
labels:
  - vscode
  - lsp
  - codegen
dependencies: []
ordinal: 97000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
承接 TASK-93。检查 null、无参变体、带参声明及调用、同名字段与零参 error。核对同一构建中的 === 和跨 JSON 边界的区别。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 LSP 与 TextMate 常用位置呈现常量色，带参变体保留类型或函数角色，不污染字段和状态路径。
- [x] #2 用普通 ADT 和 Option.None 验证同一模块或解释器中无参值的身份与只读边界，核对跨序列化用法。
- [x] #3 回归真实 VS Code、Atom One 和 VSIX，更新文档，跑通过工程验证。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
按 ADR 0019 核对解释器、生成模块与 JSON 复制。先补无参变体和 null 的身份、LSP、TextMate 回归；让常量遵循 Atom One 的 TS const 样式，按需补齐生成值保护。生成 VSIX，隔离实测默认和开启语义高亮的主题。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
旧版同一生成模块已复用普通无参变体，但 JS 可以改写对象和导出槽位。先复现冻结检查失败和常量着色错误，再按 ADR 0019 让生成器冻结无参值和含它的构造表。语义高亮按声明判断元数，TextMate 覆盖常见声明、模式、值与 null。Langium 和语法资产通过生成命令刷新。

严格编译的 Pure、Effect 和 rules 共享导出引用。真实 Pure 与 Effect Actor 都通过 Stage.Empty 和 Stage.Closed 的相等守卫，返回同一个 Stage.Closed。浏览器规则与 AOT 都覆盖 JSON 还原后 == 不同、is 仍命中，以及带参和 Timeout() 独立创建。

VS Code 1.150.0 与 1.151.1 在开发、安装 VSIX 和重载后通过。隔离配置从 0.1.2 升级至 0.1.3，Atom One Dark / Light 2.3.0 的默认、关闭、开启与仅对 statechart 开启语义着色四档中各 9 个常量位置均与 TS const 同色（#D19A66 / #986801）。pnpm run build:packages 和 pnpm run verify 通过，116 个测试文件共 1211 例。更新桌面测试按集合比较修饰符后两版桌面和 vp check 通过，VSIX 与本地构建逐字节核对。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
null、无参 ADT 变体和 Option.None 按常量着色，带参变体保留类型和构造函数区分。无参值的冻结和共享限于同一生成模块或同一解释器规则包，跨 JSON、宿主或重载边界用 is。发布物为本地 VSIX 0.1.3，未修改用户主题设置。
<!-- SECTION:FINAL_SUMMARY:END -->
