---
id: TASK-142
title: 在 LSP 中按工作区应用可选宿主契约
status: Done
assignee:
  - '@codex'
created_date: '2027-01-01T19:15:01Z'
updated_date: '2027-01-01T21:46:33Z'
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
  - docs/discussions/handoffs/TASK-142/review.md
  - docs/discussions/handoffs/TASK-142/final.md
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
- [x] #1 按工作区和文件选择纯数据契约，未启用时保留现有语言检查。配置不合法时能定位错误，不执行工作区提供的代码。
- [x] #2 未保存编辑、契约变更、撤销和切换工作区后诊断及时更新或清除。不同工作区不串用配置。
- [x] #3 相同源码和契约的 LSP 与进程内静态校验在错误码、类型等价与位置上相符，覆盖并发重建或取消。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 先用协议级回归和进程内校验对照，重现缺少可选宿主诊断的情况。
2. 实施工作区与文件级纯数据契约配置、错误定位及生命周期更新，保持既有校验，复用 TASK-132 准入规则。
3. 更新编辑器文档，验证未保存编辑、撤销、多根切换、并发或取消、错误码与位置一致性，再跑构建、类型和专项回归。交接见 docs/discussions/handoffs/TASK-142/development.md。

4. 第二轮针对含 TASK-134 的组合基线 c0239bf，先复现构建与 scenarios 识别问题，明确静态契约边界，复用共享静态准入。补双根和过期配置回归，重新构建、核对类型、协议、VSIX 与桌面。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
改动前运行 pnpm run build:packages 和 pnpm exec vp test run packages/statechart-compiler/tests/lsp/host-contracts.test.ts --maxWorkers=1。构建通过，首个 stdio 对照 0/1。相同源码与契约的静态入口给出 2 个 host-capability 和 1 个 host-service，LSP 首次发布为空。

开发完成，交独立初审。按工作区文件夹读取 statechart.hostContracts，仅对指定的已打开文件追加原进程内静态准入错误，保留语言诊断。设置与文件夹变更会重新读取，旧响应在编辑、撤销、关闭重开和切换后失效。已补正仅读客户端多余的动态注册及读取失败后缓存无法恢复的问题。

复现命令与边界见 docs/discussions/handoffs/TASK-142/development.md。共享包构建 7/7、VSIX 构建 5/5 共 9 项，两处 tsc、定向 vp check、audit:boundaries 和 git diff --check 通过。26 文件 466/466，另跑浏览器等 3 文件 48/48（有重叠）。新增配置 29 项、真实 stdio 8 项。增强关停和警告断言后，编译器入口、单独复制的编译器制品和解出的 VSIX 服务各通过协议 8/8。Linux VS Code 1.151.1 未信任双根开发宿主、独立安装、窗口重载通过。Windows 和 macOS 桌面未测，整仓门禁另行安排。验收项保留给独立审查和隔离终审。

第二轮在包含 TASK-134 的 c0239bf 先复现初审两项阻塞，类型检查退出 2，共享包构建 6/7，合法离线场景字段被误报未知。LSP 现复用进程内 parseAndValidateDocument 的静态阶段，含 scenarios 的条目报带字段路径的 host-contract-config，其他绑定独立生效。已更新清单、两包说明、设置文档和测试。组合基线重验共享包 7/7，扩展构建 5/5 和 VSIX 9 项，两处 tsc、定向 vp check、模块边界和差异检查通过。配置及进程内 46/46、完整 LSP 95/95（重叠 30 项）、文档架构及工作区 61/61。真实协议在编译目录、独立编译器制品、VSIX 服务各 9/9，含双根场景、过期响应和未保存编辑撤销。Linux VS Code 1.151.1 双根开发宿主、独立安装和窗口重载通过。复验及限制见 docs/discussions/handoffs/TASK-142/development.md 第二轮，交回初审，整仓门禁另行安排。

独立终审 2691bbb 核准 AC 1–3。开发、初审和隔离终审各自的复现记录见 docs/discussions/handoffs/TASK-142/。4593455 整仓测试 1998/1998，类型、构建、独立打包、Web 与生成物校验通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
TASK-142 已按开发交接、独立初审、隔离终审三阶段核验。验收与边界见 docs/discussions/handoffs/TASK-142/final.md（2691bbb）。4593455 整仓测试 1998/1998，类型、构建、独立打包、Web 与生成物校验通过。
<!-- SECTION:FINAL_SUMMARY:END -->
