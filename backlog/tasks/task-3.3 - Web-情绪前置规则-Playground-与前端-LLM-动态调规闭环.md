---
id: TASK-3.3
title: Web 情绪前置规则 Playground 与前端 LLM 动态调规闭环
status: Done
assignee: []
created_date: '2026-12-21T07:22:55Z'
updated_date: '2026-12-21T08:25:04Z'
labels:
  - web
  - playground
  - emotion-intake
  - llm
dependencies:
  - TASK-3.2
references:
  - apps/web/index.html
  - apps/web/src/main.ts
parent_task_id: TASK-3
priority: medium
ordinal: 6000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
在 apps/web 中新增情绪前置输入规则样例（emotion-intake.sc）与交互式面板：接入 @starter/statechart-compiler/browser，支持前端直接编辑或通过 OpenAI/MiniMax 兼容接口让 LLM 动态调整规则，校验失败自动回传 Langium 诊断触发修复，通过后热替换生效，并可触发不同刺激实时查看情绪冲量、标签、Mermaid 图与命中规则 Trace。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 apps/web/statecharts/emotion-intake.sc 通过 statechart-cli 校验并纳入 Vite+ 自动构建
- [x] #2 前端面板支持实时编辑/LLM 改写规则、展示 Langium 诊断、自动修复重试、一键回滚与刺激触发测试
- [x] #3 每次刺激评估在界面上展示 arousalDelta/tags/EmotionTrigger 及命中的规则行与解构变量 Trace
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Added apps/web/statecharts/emotion-intake.sc (plus compiled .machine.ts/.mmd), moved @starter/statechart-compiler to apps/web dependencies, and built src/emotion-playground.ts with zero-eval hot-reload, rollback, Trace UI, reasoner fact preview, and OpenAI/MiniMax/mock LLM self-healing loop.
<!-- SECTION:NOTES:END -->
