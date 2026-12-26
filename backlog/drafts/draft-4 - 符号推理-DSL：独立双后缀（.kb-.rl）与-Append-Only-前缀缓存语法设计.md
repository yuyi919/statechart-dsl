---
id: DRAFT-4
title: 符号推理 DSL：独立双后缀（.kb/.rl）与 Append-Only 前缀缓存语法设计
status: Draft
assignee: []
created_date: '2026-12-21T07:39:16Z'
updated_date: '2026-12-26T06:56:47Z'
labels:
  - reasoner
  - dsl
  - langium
  - future
  - llm-cache
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
背景：当前 @stateclause/reasoner 仍处于符号引擎扩展路线探索期，尚未到必须落地专用 DSL 的阶段；先将双后缀架构与 Append-Only 语法预研记录为草稿，待引擎核心能力收敛后再决定是否转正。
核心设计要点：
1. 双后缀多语言边界：引入独立后缀（如 .kb / .rl）而非塞进 .sc，与 .sc 在同一 Langium 4.5 工作区共享单 LSP Server 并支持跨文件 import。.sc 负责状态流转与有限分支规则（编译至 XState v6），.kb 负责声明式事实、Horn 子句推理与 ProofNode 证明树（对接 @stateclause/reasoner）。
2. Append-Only 顶层语句流与前缀缓存：禁止外层包裹块（如 kb Foo { ... }），拆分为稳定冷前缀（Preamble：pred 谓词签名、基础公理与核心规则）与热追加区（Append Log），最大化 LLM 多轮调规时的 Prompt Prefix Caching（KV Cache）命中率，并支持前端流式逐行解析与增量 apply 到 FactBase。
3. 非单调更新原语与时间轴：通过 retract（联动 FactBase.getDependents 级联清理）、set（函数式谓词 Upsert）、带 @id 规则的 disable / override 解决只追加下的修改与撤销；引入 @turn N / checkpoint 显式时间轴，配合 ProofNode 做因果溯源与快照回放。
4. 确定性 Compaction（WAL 压缩）：会话内严格 append-only，上下文或日志超阈值时通过编译器 compact 折叠被抵消的死事实与旧规则，生成干净基线作为下一周期的新冷前缀。
5. Langium 静态校验闭环：静态检查谓词名/arity 与 @id 引用完整性，为 LLM validate-fix 闭环提供即时诊断反馈。
推进前置条件：待 @stateclause/reasoner 扩展路线（非单调 TMS、认知架构集成方式等）明确且出现人机协同编辑或高频 LLM 动态规则校验需求时再启动实现。
<!-- SECTION:DESCRIPTION:END -->
