---
id: TASK-142
title: 在 LSP 中按工作区应用可选宿主契约
status: In Progress
assignee:
  - '@codex'
created_date: '2027-01-01T19:15:01Z'
updated_date: '2027-01-01T21:23:36Z'
labels:
  - lsp
  - host-contract
dependencies:
  - TASK-132
references:
  - https://github.com/yuyi919/stateclause/issues/11
  - packages/statechart-compiler/src/runtime/contracts/host.ts
  - packages/statechart-compiler/src/language/workspace
documentation:
  - docs/VSCODE.md
  - docs/discussions/handoffs/TASK-142/development.md
priority: medium
type: feature
ordinal: 148000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
下游希望在保存前发现策略签名和宿主约束漂移。编辑器要复用已有准入规则，避免维护另一套类型等价和错误解释。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 按工作区和文件选择纯数据契约，未启用时保留现有语言检查。配置不合法时能定位错误，不执行工作区提供的代码。
- [ ] #2 未保存编辑、契约变更、撤销和切换工作区后诊断及时更新或清除。不同工作区不串用配置。
- [ ] #3 相同源码和契约的 LSP 与进程内静态校验在错误码、类型等价与位置上相符，覆盖并发重建或取消。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 先用协议级回归和进程内校验对照，重现缺少可选宿主诊断的情况。
2. 实施工作区与文件级纯数据契约配置、错误定位及生命周期更新，保持既有校验，复用 TASK-132 准入规则。
3. 更新编辑器文档，验证未保存编辑、撤销、多根切换、并发或取消、错误码与位置一致性，再跑构建、类型和专项回归。交接见 docs/discussions/handoffs/TASK-142/development.md。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
改动前运行 pnpm run build:packages 和 pnpm exec vp test run packages/statechart-compiler/tests/lsp/host-contracts.test.ts --maxWorkers=1。构建通过，首个 stdio 对照 0/1。相同源码与契约的静态入口给出 2 个 host-capability 和 1 个 host-service，LSP 首次发布为空。

开发完成，交独立初审。按工作区文件夹读取 statechart.hostContracts，仅对指定的已打开文件追加原进程内静态准入错误，保留语言诊断。设置与文件夹变更会重新读取，旧响应在编辑、撤销、关闭重开和切换后失效。已补正仅读客户端多余的动态注册及读取失败后缓存无法恢复的问题。

复现命令与边界见 docs/discussions/handoffs/TASK-142/development.md。共享包构建 7/7、VSIX 构建 5/5 共 9 项，两处 tsc、定向 vp check、audit:boundaries 和 git diff --check 通过。26 文件 466/466，另跑浏览器等 3 文件 48/48（有重叠）。新增配置 29 项、真实 stdio 8 项。增强关停和警告断言后，编译器入口、单独复制的编译器制品和解出的 VSIX 服务各通过协议 8/8。Linux VS Code 1.151.1 未信任双根开发宿主、独立安装、窗口重载通过。Windows 和 macOS 桌面未测，整仓门禁另行安排。验收项保留给独立审查和隔离终审。
<!-- SECTION:NOTES:END -->
