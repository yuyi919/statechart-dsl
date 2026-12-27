---
id: TASK-100
title: 准备 @stateclause/compiler 公开 npm 制品并验证真实 tarball
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T06:35:56Z'
updated_date: '2026-12-27T06:45:12Z'
labels:
  - release
  - compiler
  - npm
dependencies: []
references:
  - TASK-99
  - packages/statechart-compiler/package.json
  - scripts/smoke-compiler.mjs
documentation:
  - docs/release.md
priority: medium
type: chore
ordinal: 102000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
外部使用者需要可直接安装的 Node、浏览器、CLI、LSP、MCP 入口。现有工作区内冒烟按清单复制，不能证明 pnpm 打出的归档无协议泄漏且能独立安装。本轮仅做预演，不上传。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 MIT 许可证、面向安装者的 README、公开元数据、文件白名单及 Node 支持范围完整，记录 CLI 别名决策并使 --version 跟随包版本。
- [x] #2 审计 pnpm pack 结果，清单无 catalog: 或 workspace:，无开发杂项、测试、源码或私有依赖，所有导出和命令目标存在。
- [x] #3 从临时项目安装 tgz，验证真实命令入口、示例编译、根与 browser 导入、LSP 与 MCP 协议，在声明支持的 Node 系列抽验。
- [x] #4 运行实际包预检、发布 dry-run 和相关测试，保留审批边界，不执行真实发布。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 检查现有 pack 内容和依赖引擎，先在隔离目录实测 Node 支持下界、打包协议和消费者入口，记录 CLI 名称决定。
2. 补齐根 MIT、npm 元数据和独立 README，核对声明、资源与 bin，CLI 从包版本读值，补 Changeset。
3. 增加真实 pnpm pack 归档审计和临时安装预检，复用独立 LSP/MCP 协议与示例验证。把预检纳入发布命令，补文档及变更日志流程核对。
4. 验收打包内容、外部安装、CLI/API/协议和 pnpm 发布预演。只运行 dry-run，不向 registry 发布。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
基线 pnpm pack 缺 README / LICENSE 且清单仍为 private，工作区公开性断言先失败。Langium 4.5 的运行时下界为 `^22.22.2 || ^24.15.0 || >=26`，编译目标 ES2023，开发仓仍锁定 Node 26.15 系列。保留 statechart-cli/lsp/mcp，增加品牌别名 stateclause，两个 CLI 名称指向同一文件，CLI 和 MCP 共用包版本。

`pnpm run release:dry-run` 在临时目录真实打包并安装 0.3.0（239,166 字节，152 项），校验 MIT 原文、白名单、6 个 exports / 4 个 bin 与类型声明，无 catalog:、workspace: 或私有运行时依赖。两种命令的帮助/版本、README 模型 check / generate、Node 与浏览器 API、浏览器构建、LSP 导航和 MCP 协议通过，pnpm 明确输出 Skip publishing (dry run)。另用 npm 安装，Node 22.22.2 / 24.15.0 / 26.0.0 / 26.15.0 均通过两处 API、CLI、示例生成和 LSP/MCP 握手，NodeNext 严格消费编译通过。

临时工作区执行真实 changeset 升版，0.3.1 归档新增 CHANGELOG.md，命令和 MCP 均报告新版本，私有扩展跟随到 0.1.4。主工作树未升版。`pnpm run test:packages`、工作区与文档漂移 11 项、定向 vp check 通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
编译器具备公开 npm 清单、安装说明和 MIT 许可。发布与预演前都必须通过真实归档检查及隔离安装。仅做发布准备，未上传制品或创建标签。
<!-- SECTION:FINAL_SUMMARY:END -->
