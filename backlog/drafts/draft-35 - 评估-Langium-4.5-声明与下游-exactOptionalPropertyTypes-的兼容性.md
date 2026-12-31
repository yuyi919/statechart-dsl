---
id: DRAFT-35
title: 评估 Langium 4.5 声明与下游 exactOptionalPropertyTypes 的兼容性
status: Draft
assignee: []
created_date: '2026-12-31T11:22:35Z'
labels:
  - compiler
  - types
  - dx
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
### 复现与影响

TASK-121 在独立目录安装编译器 tarball，用 TypeScript 7.1.2 编译 [动态机器指南](../../docs/LIVE-MACHINE.md) 的 Node 与浏览器示例。`--strict --exactOptionalPropertyTypes` 配合完整依赖声明检查时，`langium@4.5.0/lib/parser/cst-node-builder.d.ts` 第 102、114、136、160 行各有一处 TS2420。`container` 属性类型包含 `undefined`，与接口的可选属性声明不兼容。启用这两项的宿主可能在接入时遇到类型检查错误，运行时不受影响。

独立项目只需在 `index.mts` 写 `import type { CstNode } from "langium"` 和 `export type Node = CstNode`，然后运行 `tsc --noEmit --strict --target ES2023 --module NodeNext --exactOptionalPropertyTypes index.mts`。没有引用编译器时四条诊断也完全一致。基线已从两入口公开 Langium AST 类型。

### 已验证绕法与待裁定

实际安装包用 `--strict`、完整依赖声明检查及 NodeNext 或打包器解析均通过。保留精确可选属性时，沿用 [工作区配置](../../tsconfig.base.json) 的 `skipLibCheck: true` 也通过，仍检查宿主源码，但会跳过其他依赖的声明文件。需要同时严格检查所有声明的宿主仍受影响。

建议维护者评估上游修复版兼容性，或是否为纯运行时消费者另设不暴露 AST 的类型入口。维持现有公开类型，避免在动态 API 改动中改变依赖版本或隐藏既有声明。
<!-- SECTION:DESCRIPTION:END -->
