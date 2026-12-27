---
id: TASK-105
title: 用 CLI 在当前项目安装 StateClause 语言 Skill 并输出 Agent 使用提示
status: Done
assignee:
  - '@codex'
created_date: '2026-12-27T13:31:44Z'
updated_date: '2026-12-27T13:37:24Z'
labels:
  - cli
  - skill
dependencies: []
references:
  - TASK-62
  - TASK-100
  - packages/statechart-compiler/src/cli/main.ts
  - skills/stateclause/SKILL.md
documentation:
  - CONTRIBUTING.md
priority: medium
type: feature
ordinal: 107000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
编译器包已包含完整的 skills/stateclause，外部项目目前要手动定位和复制。提供单条显式命令离线安装，避免重复维护指南或改写项目协作规则。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 在项目根运行 stateclause install-skill 或 statechart-cli install-skill，将包内 SKILL.md、references/、examples/ 原样复制至当前目录的 .agents/skills/stateclause/，不依赖源码仓库、MCP 或网络。
- [x] #2 显示安装位置和一段可直接给 Agent 的提示，说明何时使用 StateClause Skill 以及改动 .sc 后如何校验，不改 AGENTS.md 或其他 Skill。
- [x] #3 相同内容重复执行无需改写，遇到自定义内容或路径冲突时保留原文件并给出明确反馈。通过真实 tarball 隔离安装复验，同步文档与 Changeset。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 用现有隔离消费冒烟和临时项目覆盖真实命令、目录完整性、触发提示、重复执行和冲突保护，确认旧 CLI 无此入口。
2. 从 CLI 的已打包资源解析路径，只向当前项目 .agents/skills/stateclause 安装，成功后提供可复制的 Agent 指令。不增加依赖、隐式安装或全局配置。
3. 同步 README、安装指南、Changeset，复验构建与真实 pnpm tarball、仓外执行、完整测试和生成物检查。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
基线 231147e 的隔离 CLI 报 unknown command install-skill。新增单条显式命令，不加全局安装、隐式生命周期或自动修改 AGENTS.md。按模块位置读取 dist/skills/stateclause，在当前目录下临时复制完成后再移入目标。相同内容直接复用，有差异时提示先移走旧目录，路径不是实际目录时停止。同步修正 Skill 开头固定的旧 CLI 版本说明，新增 minor Changeset。

pnpm run build:packages、check:pack、专项 5 文件 34 项和 pnpm run verify 通过（34/34，118 文件 1235 项）。隔离消费冒烟真实安装并逐文件比对，使用安装副本求值、生成和 emit-pkg --effect。另在带中文和空格的仓外目录从 tgz 离线安装，两个命令名、提示、14 份文件、triage.sc 校验和重复运行保持时间戳均通过。核对其他 Skill 和 AGENTS.md 未变，本地配置改动、三级目录位置的文件或链接均拒绝覆盖。Node 22.22.2、24.15.0、26.0.0、26.15.0 分别通过首次及重复安装。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
在项目根执行 pnpm exec stateclause install-skill 即可离线安装随包语言指南、参考页和示例，并获得可给 Agent 的提示。保留 statechart-cli 入口和本地改动。已通过打包隔离与整仓验证，未发布 npm。
<!-- SECTION:FINAL_SUMMARY:END -->
