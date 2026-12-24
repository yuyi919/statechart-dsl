---
id: TASK-70
title: 恢复 Windows 文件 URI 下的 LSP Quick Fix 与跨平台验证
status: Done
assignee:
  - '@codex'
created_date: '2026-12-24T13:42:42Z'
updated_date: '2026-12-24T13:56:14Z'
labels:
  - lsp
  - compiler
  - ci
dependencies: []
ordinal: 79000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-68 和 TASK-69 的跨平台验收发现基线 89df97e 与 1ede4be 的 Verify 在 Windows 运行 scripts/smoke-protocols.mjs 的 checkLsp 时返回空操作，丢失 Timeout() 和 _，Ubuntu 同一断言通过。关联 TASK-63。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 复现同一文件的客户端与服务端 URI 表示差异，非同一文件、过期诊断和错误版本仍受保护。
- [x] #2 兼容版本化和旧客户端的编辑，保留两项真实 Quick Fix 断言，验证本地全量和远端矩阵。
- [x] #3 双入口六组测试在 Windows 和 Linux 都使用示例宿主的依赖做严格编译并执行。导出 Skill 仅容许 triage.sc 的 peak 既有告警，路径匹配遵守宿主规则。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
对照 Actions 51414671705 和 51590010054，先在本机以 Windows 风格 URI 和真实 stdio 协议复现，再限制产品修复到 LSP 文档识别和编辑定位。不改 DSL、文法或 CI 门禁。针对后续暴露的测试路径问题，在真实 effect-consumer 下隔离每个双目标样例，消除临时路径的跨卷 node_modules 联接。以系统路径规则识别 triage.sc。运行专项、整仓和生成物检查并核对分支 Verify。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
同一文档的 Windows 客户端 URI 在打开时保留 D:，Langium 同步后保存 d%3A，codeAction 参数仍为 D:。修复前两项新增单测均返回 []，分离工作树真实 stdio 对照中 14 次请求有 8 次失败。改为按 Langium UriUtils.normalize 识别同一文档，并用调用方原 URI 作编辑目标。保留原有版本、正文、诊断与范围检查。修复后 18 个测试、6 个 stdio 会话共 14 个正反例均通过，版本 4 的替换范围准确，修复后版本 5 不接受旧诊断。不同文件、盘符和查询参数均不会误收编辑。

本地 build:packages、编译器 tsc、verify（25 项任务、93 个文件、963 例）通过。把 smoke-protocols 的临时文件名改为 order+fees.sc，在 Linux 也必经客户端 + 和服务端 %2B 的差异。独立重跑 smoke-packages 全部通过，仍要求返回 Timeout() 和 _ 并实际应用修复。

6ea64bf 对应的 Verify 51597754692 已通过 Ubuntu 全量和 Windows 协议冒烟。Windows 测试中另有 7 项失败，6 项共用 dual-fixture 的 tsc 无法定位 node 类型（TS2688），另 1 项将 Langium 返回的小写盘符和宿主大写盘符直接比较，使 triage.sc 的预期诊断落到零告警分支。

3398d06 的 Verify https://github.com/yuyi919/statechart-dsl/actions/runs/51598985134 两端通过。Windows 和 Ubuntu 均为 0/8 缓存、25/25 任务、93 个文件 963 个测试，含安装产物的协议冒烟与 check-generated。保留 tsc --strict --types node，双入口样例使用真实 effect-consumer 下的独立临时目录，避免跨盘符联接。通过 node:path.relative 对照同盘符大小写、异盘符、同名异目录和 POSIX 大小写。

本地 8 文件 46 项专项、build:packages、编译器 tsc、verify 和生成物检查通过。含空格与 + 的临时路径下再测 155 个嵌套算式 × 17 组输入，1,262 次有限结果和 1,373 次预期失败，与编译出的 rules、Pure、Effect 对照共 7,905 次一致。导出 Skill 的 speed.sc 在隔离目录实测三臂和两种溢出，CLI 与浏览器入口一致。VS Code 1.151.1 开发宿主和已安装 VSIX 重载通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
已恢复 Windows 下同一文件以不同 URI 表示时的 Quick Fix。测试按宿主路径规则识别示例，双入口严格编译与真实执行不再依赖跨卷目录联接。未修改语言语义、依赖版本或 CI 检查范围。
<!-- SECTION:FINAL_SUMMARY:END -->
