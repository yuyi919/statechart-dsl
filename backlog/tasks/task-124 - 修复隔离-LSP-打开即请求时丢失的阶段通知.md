---
id: TASK-124
title: 修复隔离 LSP 打开即请求时丢失的阶段通知
status: Done
assignee:
  - '@codex'
created_date: '2027-01-01T11:53:16Z'
updated_date: '2027-01-01T12:14:54Z'
labels:
  - lsp
  - regression
  - ci
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/actions/runs/53134066714
  - https://github.com/yuyi919/stateclause/actions/runs/53136519565
type: bug
ordinal: 125000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-123 推送后 Ubuntu 制品冒烟收到 LSP ended before shutdown。复用 TASK-102 的真实 stdio 探针，在独立包并发回放中观察到第 13 步已返回格式化和文档诊断，documentSymbol 请求 8 未返回，20 秒后客户端终止。定位丢失信号，保留未保存内容和完整现有断言。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 用可重复的局部测试固定丢失响应的条件，先红后绿。保留请求取消与工作区解析门槛。
- [x] #2 隔离包重放打开即格式化和符号请求，保留原 20 秒限时及 13 步断言。
- [x] #3 就近验证包、LSP 以及工作区检查，复核生成物、双平台 CI，记录验证范围。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 对照隔离重放、Langium 阶段监听与事件释放，定位同一轮多个请求的等待条件。
2. 写最小反例，按本仓职责边界处理等待或注入，保持语言、公开 API 和取消语义。
3. 重跑并发 stdio、编辑器专项、全量验证和 CI。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Ubuntu 的 Verify 在 9e204a7 首次运行遇到 LSP ended before shutdown，重跑成功。旧隔离包在 48 轮里 47 次通过，另 1 次在 didOpen 后已收格式化及诊断，但文档符号请求 8 未返回。Langium 4.5 会复制阶段监听器，执行期间才到达的等待会错过这份副本，currentState 此时尚未更新。真实 DI 测试在 Parsed 和 IndexedReferences 两处稳定先红，取消对照通过。

将模块文档构建和校验完成记录归到 language/workspace，module-symbols 只做符号与模型索引。保留上游 runCancelable 和单文档等待，等工作区状态发布后集中唤醒，取消请求清理订阅，空批次和失败重建有专项测试。新增 compiler 和扩展 patch 变更集。复核发现关闭时仍可能有最后一条通知，客户端先排空 stdout 再核对退出码，保留原 13 步与 20 秒。真实子进程在最后一条通知下从退出 13 变为 6/6 正常，隔离协议跟踪 144/144，原版客户端 96/96。独立复核另发现 EOF 截断尾帧漏检，补断言后 161 个消息分片点及截断的头和体通过。

定向验证覆盖编辑器、文档、架构、动态机器和网页，16 文件 286 项通过。Linux x64 真实 VS Code 1.151.1 / Node 24.22.3 在 Xvfb 中用隔离用户目录验证开发扩展双根未信任工作区和单文件安装 VSIX，重载、语义高亮、格式化、快修、跳转、语言服务异常重启和退出通过。共 9 个 VSIX 文件。

本地验收使用 Node 26.15.0、pnpm 12.29.0 和 DRAFT-34 的串行设置。pnpm run verify 38/38，Vitest 144 文件 1793 项，格式、lint、类型、隔离安装与生产检查通过。工作区和根配置共 16 个逐一 tsc --noEmit 通过。最终定向 4 文件 33 项通过，包括工作区 5 项、AOT 对照 12 项、网页 8 项与文档 8 项。XState v6 独立实验 pnpm run check 全部通过，含 3 项 IR、22 项轨迹、绑定、制品与 9 项探针。相对 97b6ff1，根与浏览器 TS 导出名称仍分别为 320 和 289。粗筛 317 文件 841 边，零环、零新增和零过期，21 条存量未变。生成区域与 HEAD 一致。双平台流水线及提交后独立包检查待推进。

22d8a6b 的 Verify 53136519565 在 Ubuntu 与 Windows 首次运行均通过。逐项核对日志，两端都为 38/38 任务，144 个文件 1793 项，零任务缓存复用，隔离协议、生产、类型及生成物检查通过。校验了本地 check:pack 的 208 个归档文件，临时安装 CLI、别名、Node、浏览器、MCP 和 LSP 通过。纯版和 Effect 独立消费者、禁用字符串代码生成的门控和巡检示例、浏览器 CSP 下的热替换和回滚均通过。Node 18.20.4 在该提交独立副本上的 10 组负例均命中，报告与 Node 26 一致。复用 DRAFT-34 的串行验证设置，未更改全局或单项限时。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
修复打开未保存文档时工作区请求错过阶段发布的问题，保持取消和单文档查询行为。制品客户端排空退出前通知，检测截断消息并报告尚未应答的请求。真实 VS Code 开发与已安装扩展、隔离制品、Linux 和 Windows 全量验证通过。升级 Langium 时按阶段发布与取消测试核对是否仍需适配。
<!-- SECTION:FINAL_SUMMARY:END -->
