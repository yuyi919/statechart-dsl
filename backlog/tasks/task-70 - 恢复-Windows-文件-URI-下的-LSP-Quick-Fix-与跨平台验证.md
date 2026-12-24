---
id: TASK-70
title: 恢复 Windows 文件 URI 下的 LSP Quick Fix 与跨平台验证
status: In Progress
assignee:
  - '@codex'
created_date: '2026-12-24T13:42:42Z'
updated_date: '2026-12-24T13:46:19Z'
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
- [ ] #2 兼容版本化和旧客户端的编辑，保留两项真实 Quick Fix 断言，验证本地全量和远端矩阵。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
对照 Actions 51414671705 和 51590010054，先在本机以 Windows 风格 URI 和真实 stdio 协议复现，再限制修复到 LSP 文档识别和编辑定位。不改 DSL、文法或 CI 门禁。运行专项、整仓和生成物检查并核对分支 Verify。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
同一文档的 Windows 客户端 URI 在打开时保留 D:，Langium 同步后保存 d%3A，codeAction 参数仍为 D:。修复前两项新增单测均返回 []，分离工作树真实 stdio 对照中 14 次请求有 8 次失败。改为按 Langium UriUtils.normalize 识别同一文档，并用调用方原 URI 作编辑目标。保留原有版本、正文、诊断与范围检查。修复后 18 个测试、6 个 stdio 会话共 14 个正反例均通过，版本 4 的替换范围准确，修复后版本 5 不接受旧诊断。不同文件、盘符和查询参数均不会误收编辑。

本地 build:packages、编译器 tsc、verify（25 项任务、93 个文件、963 例）通过。把 smoke-protocols 的临时文件名改为 order+fees.sc，在 Linux 也必经客户端 + 和服务端 %2B 的差异。独立重跑 smoke-packages 全部通过，仍要求返回 Timeout() 和 _ 并实际应用修复。
<!-- SECTION:NOTES:END -->
