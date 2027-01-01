---
id: TASK-132
title: 扩展 HostContract 的槽位签名、服务依赖与初态约束
status: Done
assignee:
  - '@codex'
created_date: '2027-01-01T19:14:00Z'
updated_date: '2027-01-01T20:38:54Z'
labels:
  - runtime
  - host-contract
dependencies: []
references:
  - https://github.com/yuyi919/stateclause/issues/10
  - https://github.com/yuyi919/stateclause/issues/11
  - packages/statechart-compiler/src/runtime/contracts/host.ts
  - packages/statechart-compiler/src/runtime/contracts/outline.ts
  - packages/statechart-compiler/src/runtime/contracts/signature.ts
documentation:
  - docs/LIVE-MACHINE.md
  - docs/discussions/handoffs/TASK-132/development.md
  - docs/discussions/handoffs/TASK-132/review.md
  - docs/discussions/handoffs/TASK-132/final.md
priority: high
type: feature
ordinal: 138000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
现有 exact 只覆盖指定的事件与规则表集合。模型可以通过这些检查却声明额外 action 或要求新服务。宿主需要在安装版本、执行任何回调之前完成静态准入。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 可选地校验 actions、guards、actors、delays 的名称、种类、入参、返回或失败类型及要求的服务，允许宿主显式声明空白名单。
- [x] #2 支持指定初态、限制模型能力，并明确缺省与 exact 的组合。类型等价写法不误报，新增未授权项或漏项给出路径和位置。
- [x] #3 validate、outline、Live 和热更新共用同一份校验。违约不会调用宿主或覆盖旧版，未启用新选项时兼容既有单机契约。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 用单机正反例固定四种宿主槽位、服务、根初态、能力与 exact 的缺省和显式约束，记录改动前失败。
2. 在既有 checkHostContract 中复用签名比较和声明投影，报告契约路径与源码范围。保持语言规则、旧契约与宿主绑定边界。
3. 跨 validate、outline、Live 和 Store 验证违规前置拒绝、旧 Actor 与历史不变，复核 Node 与浏览器入口。
4. 补动态机器手册与发布说明，跑构建、类型、定向测试和边界检查并记录结果。

5. 根据第一轮初审退回修正 AC 2，以重复联合、Promise 内重复和双向 outline 回填作回归，验证真实类型变更仍被拒绝并保留正确版本。

6. 对首轮整仓门禁中超时的两个用例独立复测，按同一工具链对照原候选、改动前和当前代码，保留原测试时限，记录可复验命令及范围。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
改动前运行 pnpm exec vp test run packages/statechart-compiler/tests/runtime/host-slots.test.ts，7 例中 1 个兼容正例通过、6 个反例失败。空组 exact 漏掉 7 项，新增宿主签名与根初态未检查。Live 与 Store 总计读取 2 次宿主绑定，Store 在校验前展开了 options，需避免提前访问。

开发完成，交 docs/discussions/handoffs/TASK-132/development.md 初审。HostContract 复用 outline 槽位投影与签名比较，核对完整位置参数、成功值、Actor 返回和失败类型、依赖集及根初态。exact 只关闭给出的组，allowedCapabilities 独立限制声明和使用。Live 与机器 Store 在校验通过后才读取宿主回调绑定。
实测 pnpm run build:packages、编译器 tsc、定向 vp check、audit:boundaries、pnpm run test:packages 均通过。定向 Vitest 14 文件 186 例通过，其中新增 9 例。两端实际制品往返 28 个独立单机的 57 个槽位，57 次错误成功类型均被拒绝。手册四段示例完成编译和执行。整仓门禁与 AC 核销留待独立审查和隔离终审。

第二轮处理第一轮初审 AC 2 退回。Actor 成功值投影曾对重复联合误加 Awaited，两端四条路径误拒。补正前签名测试 10 通过、5 失败。现使用同一结构等价键识别仅重复的成员，保留 returnType 和别名边界。等价改写四项均通过并进入第 2 版，真实类型变化和泛型换序仍拒绝且保留第 2 版。
第二轮复跑 build:packages、编译器 tsc、定向 vp check、audit:boundaries、test:packages 和 git diff --check，均通过。签名用例 15/15，定向 14 文件 193/193。复审证据已追加到 docs/discussions/handoffs/TASK-132/development.md，等待独立复审。

补充复验见开发记录。首轮 9db2d34 整仓 1831/1833，两例超过 5000 毫秒。同版独立导出首次两例超时、再次 54/54，改动前 e67a713 数值用例亦曾超时。第二轮 3e8fd47 两文件分别复跑 44/44、10/10，保留原时限，无断言失配。CLI 启动耗时沿用 DRAFT-34，双目标守卫计时新增 DRAFT-36。此次仅登记与补证，整仓复核另行安排。

独立终审 8a80681 核准 AC 1–3。开发、初审和隔离终审各自的复现记录见 docs/discussions/handoffs/TASK-132/。c53e855 整仓测试 1913/1913，类型、构建、独立打包、Web 与生成物校验通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
TASK-132 已按开发交接、独立初审、隔离终审三阶段核验。验收与边界见 docs/discussions/handoffs/TASK-132/final.md（8a80681）。c53e855 整仓测试 1913/1913，类型、构建、独立打包、Web 与生成物校验通过。
<!-- SECTION:FINAL_SUMMARY:END -->
