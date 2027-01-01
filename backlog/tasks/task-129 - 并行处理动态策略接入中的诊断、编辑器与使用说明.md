---
id: TASK-129
title: 并行处理动态策略接入中的诊断、编辑器与使用说明
status: Done
assignee:
  - '@codex'
created_date: '2027-01-01T19:13:25Z'
updated_date: '2027-01-01T21:13:56Z'
labels:
  - dx
  - parallel
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/10
  - https://github.com/yuyi919/stateclause/issues/11
documentation:
  - docs/MCP.md
  - docs/LIVE-MACHINE.md
  - docs/discussions/handoffs/TASK-129/development.md
  - docs/discussions/handoffs/TASK-129/review.md
  - docs/discussions/handoffs/TASK-129/final.md
priority: medium
type: task
ordinal: 130000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
把可单独合入的小项放在同一组，按子项分别领取。解析提示、编辑器、能力说明、独立分发、资源清理各有独立写入范围。已有 guard 比较提示与 MCP 共同字段按现有契约回归，不重复立项。CLI 漂移检查、协议和运行时能力单独跟踪。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 各子项都有独立的验证证据，可单独交付或回退。
- [x] #2 汇合后核对示例与用户手册中的命令和诊断，保持既有合法语法、工具错误分类与宿主接口兼容。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
按五个子项的独立范围并行分派开发。每项分别写开发与审查文档，提交后由隔离的最终审查者同时核对两份记录与候选提交。任一阶段可因证据不足、交接不清或行为偏差退回。父项以所有子项验收和整体验证为准。

在合并候选 a253edb 上逐项核对五份开发记录，检查各独立提交可从共同基线单独应用和撤回。运行整仓 verify、生成物检查，复跑浏览器诊断、守卫修复、投影和生成、独立分发、取消与求值异常示例及 MCP 错误分类。父项保持 In Progress，独立初审与隔离终审核销前不勾选 AC。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
父项开发整合候选 a253edb。五个子项均可独立应用、撤回，重放得到相同候选树。合并后实测 Chromium 与 CLI 的 21 个模型、编辑器修复和 Live 与 MCP 回放、VS Code 开发与安装宿主、手册生成和双包管理器消费、异常回收正反例。整仓测试 1873/1881，8 个 TestTimeoutError。保留原阈值，失败文件和文档测试在单进程下最终 8 文件 117/117，生产烟测、生成物检查通过。整仓命令本次未一次性通过，后续由协调者独占复验。具体步骤及限制见 docs/discussions/handoffs/TASK-129/development.md。保持 In Progress，待独立审查和隔离终审核销。

第二轮开发候选 05e1ca1。保留首轮临时索引结果，修正实际撤回范围，排除 Backlog 和交接历史。旧版 68ce554 连同记录撤回时五项均断链，保留记录时仅 TASK-129.1 和 TASK-129.2 断链。TASK-129.2 单独交付的历史链接问题已由 05e1ca1 修订。新版共同基线上单独交付 5/5、合并候选单独撤回 5/5 均在恢复前通过链接检查，十次恢复树一致。版本更新前后均通过，构建 7/7，诊断、守卫、文档回归 64/64。核对 c53e855 低并发整仓 1913/1913，之后仅改任务与交接记录。TASK-129.3 的范围外发现已登记 DRAFT-37，默认守卫的接线按 contracts.slots.optional 判断。保留 In Progress，待独立初审和新的隔离终审。

独立终审 31cfd03 核准 AC 1–2。开发、初审和隔离终审各自的复现记录见 docs/discussions/handoffs/TASK-129/。经独立交付、撤回和二轮复核，6e7ea5a 整仓测试 1935/1935，类型、构建、独立打包、Web 与生成物校验通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
TASK-129 已按开发交接、独立初审、隔离终审三阶段核验。验收与边界见 docs/discussions/handoffs/TASK-129/final.md（31cfd03）。经独立交付、撤回和二轮复核，6e7ea5a 整仓测试 1935/1935，类型、构建、独立打包、Web 与生成物校验通过。
<!-- SECTION:FINAL_SUMMARY:END -->
