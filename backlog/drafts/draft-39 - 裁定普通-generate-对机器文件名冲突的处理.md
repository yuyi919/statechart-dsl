---
id: DRAFT-39
title: 裁定普通 generate 对机器文件名冲突的处理
status: Draft
assignee: []
created_date: '2027-01-01T21:28:16Z'
labels:
  - cli
  - aot
  - codegen
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
来源为 TASK-141 在基线 9c05682e0cb5ffcab4cbf726c8056ffacacbff56 的 CLI 实测。细节见 [开发交接](../../docs/discussions/handoffs/TASK-141/development.md)。定位到 `packages/statechart-compiler/src/cli/generator.ts` 的 `toKebabCase` 和 `generateFromModel`。

向空目录写入 `overlap.sc`，内容为 `machine FooBar {} machine Foo_Bar {}`。编译器 0.3.0 执行 `stateclause generate overlap.sc -d out` 返回 0，两次报告生成 `out/foo-bar.machine.ts`。文件中只剩 `implementFoo_Bar`，先前机器代码丢失。

已验证的绕法是将第二台改名为 `FooPanel`，在新目录生成后两个文件分别为 `foo-bar.machine.ts` 和 `foo-panel.machine.ts`，本轮 `generate --check` 返回 0。改名前新检查会就冲突路径返回 1，且不写文件。已有宿主引用机器名时重命名需同步更新绑定。TASK-141 只增加只读检查，保持普通生成输出不变。

待裁定普通 CLI 与编程接口是否在写入前拒绝整个冲突批次，或引入显式命名方案。后者需要评估现有导入路径、实现骨架和 Mermaid 文件的迁移。
<!-- SECTION:DESCRIPTION:END -->
