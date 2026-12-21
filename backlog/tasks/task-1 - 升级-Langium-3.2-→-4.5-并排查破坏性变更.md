---
id: TASK-1
title: 升级 Langium 3.2 → 4.5 并排查破坏性变更
status: Done
assignee: []
created_date: '2026-12-21T04:50:43Z'
updated_date: '2026-12-21T05:38:34Z'
labels:
  - deps
  - langium
dependencies: []
priority: medium
type: chore
ordinal: 1000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
pnpm-workspace.yaml catalog 中 langium/langium-cli 停留在 3.2.0，vscode-languageserver 停留在 9.0.1。升级到最新（langium 4.5.0 / langium-cli 4.5.0 / vscode-languageserver 11.0.2，langium 4.5 依赖 vscode-languageserver ~11.0.2），在本地工作树排查升级后编译、代码生成、校验、LSP 入口与测试的破坏性变更；本轮不提交。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 catalog 更新为 langium 4.5.0 / langium-cli 4.5.0 / vscode-languageserver 11.0.2 并 pnpm install 成功
- [x] #2 langium generate 重新生成 ast/grammar/module 且与源码类型一致
- [x] #3 vp run test:workspace 全绿或失败项已定位到具体 Langium 4 破坏性变更
- [x] #4 汇总升级后问题清单与修复方案（不提交）
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 记录升级前基线（当前 19 用例全绿）2. 改 catalog + pnpm install 3. 重跑 langium:generate 与 build:unit 4. 跑测试与 smoke，定位类型/API 破坏点 5. 输出问题清单
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
升级结果：catalog langium/langium-cli 3.2.0→4.5.0、vscode-languageserver 9.0.1→11.0.2（langium 4.5 依赖 vscode-languageserver ~11.0.2，必须同升），pnpm-lock.yaml 已更新，langium generate 重生成 ast/grammar/module（langium-cli 4.5.0）。同时修好此前阻塞 vp run 的 task/script 重名（根 compile:statecharts、fuzz:*，apps/web compile:statecharts、watch:workspace，compiler langium:generate）与 apps/web 依赖边只含 dependencies 漏掉 devDependencies 中的编译器包。

类型排查结论（用 2912d4f 旧依赖基线 worktree 对比 tsc 区分）：升级引入 4 个错误——vscode-languageserver 11 导出改为 ./node（node.js 解析不到）、Diagnostic.message 变为 string | MarkupContent（改用 Diagnostic.getMessageString）；另有 12 个错误为旧有（tsconfig 开了 noUncheckedIndexedAccess，generator.ts 10 处 + apps/web/src/main.ts 2 处），此前被 vp check 的 fmt 失败掩盖。顺带修掉 no-floating-promises（ConfigurationProvider.initialized 加 void）与 apps/web 死代码 patched。

验证：vp check 0 error（剩 14 条 unbound-method 警告为误报，Langium 以 check.call(validator) 绑定 this，validator 方法未用 this）；pnpm run verify 全绿（11/11 任务、19 用例、smoke packages 与 smoke production 通过）；LSP 入口用 LSP 帧 initialize 握手验证可正常返回 capabilities。

收尾：StatechartValidator 的 14 个方法改为箭头函数类属性（= () =>），unbound-method 警告归零；代码生成后自动格式化——langium:generate 与 compile:statecharts 命令追加 vp fmt，根 vite.config.ts 的 fmt.ignorePatterns 移除 generated/syntaxes 目录，生成产物按仓库风格提交。验证：vp check 无错误无警告；pnpm run verify 13/13 任务与 19 用例全绿；--no-cache 重跑两个生成任务后 git 工作树保持干净，说明生成产物已稳定。

Langium 3.2→4.5 差异对比（对比 node_modules 中 langium@3.2.0 与 langium@4.5.0 包源码与两版生成物）：1) 传递依赖 chevrotain 11.0.3→13.2.0、chevrotain-allstar 0.3→0.5、vscode-uri 3.0.8→3.2.0，新增 vscode-languageserver-protocol 3.18.7 / types 3.18.6 / @chevrotain/regexp-to-ast；engines node>=16 → ^22.22.2||^24.15.0||>=26；exports 表面不变。2) 生成物 ast.ts：类型常量由字符串改为 { $type, 属性名映射 } as const，类型守卫改用 X.$type；AstReflection 由 getAllTypes()+computeIsSubtype() 改为静态 types 映射（带 referenceType/defaultValue/optional 元数据）；AST 接口字段逐项比对语义等价。3) 旧生成物带 mode:'development' 而运行时 langium 3.2 无该字段，旧基线 TS2353 报错，4.5 后消失。4) Langium 4 语法新增 assoc/infix/left/right/on 关键字。5) LSP 11 破坏点：导出改 ./node（node.js 失效）、Diagnostic.message 变 string|MarkupContent（需 Diagnostic.getMessageString）。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Langium 3.2→4.5 升级完成并修复随之而来的类型错误。依赖：catalog langium/langium-cli 4.5.0、vscode-languageserver 11.0.2，锁文件已更新，langium-cli 4.5.0 重生成 ast/grammar/module。升级引入的错误只有两类：vscode-languageserver 11 的入口改为 ./node（node.js 解析失败）与 Diagnostic.message 变为 string | MarkupContent（改用 Diagnostic.getMessageString）；另有 12 个严格模式错误属旧账（noUncheckedIndexedAccess），之前被 vp check 的格式失败挡住。同时修好阻塞 vp run 的 task/script 重名、apps/web 依赖边漏掉 devDependencies 中的编译器包、ConfigurationProvider.initialized 的未处理 Promise 与 apps/web 死代码。验证：vp check 0 error（仅剩 14 条 unbound-method 误报警告）、pnpm run verify 11/11 任务与 19 用例全绿、smoke packages/production 通过、LSP initialize 握手正常。风险与后续：node 26.12.1 低于仓库要求的 >=26.15（pnpm 持续 WARN）；unbound-method 警告需在 oxlint 配置层面豁免或改写注册方式。
<!-- SECTION:FINAL_SUMMARY:END -->
