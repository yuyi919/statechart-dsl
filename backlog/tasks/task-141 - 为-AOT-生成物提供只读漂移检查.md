---
id: TASK-141
title: 为 AOT 生成物提供只读漂移检查
status: Done
assignee:
  - '@codex'
created_date: '2027-01-01T19:15:00Z'
updated_date: '2027-01-01T21:46:31Z'
labels:
  - cli
  - aot
  - packaging
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/11
  - packages/statechart-compiler/src/cli/main.ts
  - packages/statechart-compiler/src/cli/write-package.ts
  - scripts/check-generated.mjs
documentation:
  - docs/EMIT-PKG.md
  - docs/discussions/handoffs/TASK-141/development.md
  - docs/discussions/handoffs/TASK-141/review.md
  - docs/discussions/handoffs/TASK-141/final.md
priority: medium
type: feature
ordinal: 147000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
宿主目前要手写生成物对照脚本。仓内 check-generated 依赖固定工作区，外部消费方需要可在 CI 复用的原生命令。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 明确 generate 与 emit-pkg 的 --check 适用范围，区分缺失、已修改、过期孤儿文件和生成失败。干净产物退出成功，漂移返回非零并指出路径。
- [x] #2 检查全程只读，孤儿判定有可靠归属依据，保留用户手写实现和无关文件。覆盖空目录、改名、删除模型和不同换行的行为。
- [x] #3 在独立消费目录验证重生成后检查通过，并对照普通生成命令确认输出未变。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 以构建后的 CLI 固定普通 generate、emit-pkg 的内容和失败行为，用选项尚未支持的负例锁定差距。
2. 共用单机与包的内存产物，检查分支不触发写入。按既有机器文件头、包摘要及目标清单识别孤儿，明确文件/目录、Mermaid、手写实现、Effect、构建出口及换行边界。
3. 补齐帮助、用户文档与 Changeset。运行 CLI 回归、模块边界、类型和编译器构建。在隔离消费目录安装本地归档，对照正常输出、漂移、重生成和复检，证据写入 docs/discussions/handoffs/TASK-141/development.md。整仓门禁由协调者统一调度。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
开发第一轮。基线两条 CLI 都以 1 拒绝 --check，新增的首批 6 例均先失败。现复用普通生成的内存内容，检查只读，退出 0 表示一致，1 表示无法完成，2 逐项报告 missing、modified 或 orphan 和路径。生成目录只认机器专属文件头，包只按完整可信清单和摘要识别过期文件。文件选择、--impl、--mermaid、--effect、空目录、换行及构建出口的边界见 docs/EMIT-PKG.md。

实测 Node.js 26.15.0、pnpm 12.29.0、Vite+ 1.10.0。编译器 build:unit、tsc、vp check、audit:boundaries 和 10 个专项测试文件的 113 项均通过，含 8 项新增检查。独立消费项目安装本地编译器归档、运行 checkCommands。单机、纯包、Effect 包共 19 份普通输出与基线逐字节一致。三种模式更改模型后均返回 2，重生成、保留宿主文件、两包实际构建后复检通过。可独立复现的命令和限制见 docs/discussions/handoffs/TASK-141/development.md。整仓门禁由协调者排队执行，保留 In Progress 和全部 AC 待终审。

另登记并回读 DRAFT-39。基线普通 generate 对 FooBar 和 Foo_Bar 写入同名文件，后者覆盖前者。实测改名为 FooPanel 后生成两个文件且检查通过。新 --check 直接报告路径冲突。普通写入的冲突处理与命名兼容性留待维护者裁定。

独立终审 2691bbb 核准 AC 1–3。开发、初审和隔离终审各自的复现记录见 docs/discussions/handoffs/TASK-141/。4593455 整仓测试 1998/1998，类型、构建、独立打包、Web 与生成物校验通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
TASK-141 已按开发交接、独立初审、隔离终审三阶段核验。验收与边界见 docs/discussions/handoffs/TASK-141/final.md（2691bbb）。4593455 整仓测试 1998/1998，类型、构建、独立打包、Web 与生成物校验通过。
<!-- SECTION:FINAL_SUMMARY:END -->
