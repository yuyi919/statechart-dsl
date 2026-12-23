---
id: TASK-53
title: 调研 Langium 官方方案并为 StateClause 编写 VS Code 扩展
status: Done
assignee:
  - '@codex'
created_date: '2026-12-23T04:26:15Z'
updated_date: '2026-12-23T05:08:06Z'
labels:
  - vscode
  - langium
  - lsp
  - research
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
## 交接目标

让使用者安装本地 VSIX 后，打开 .sc 即可获得 StateClause 高亮、实时诊断和经验证的语言服务，无需安装本仓库或单独配置 LSP 路径。先做有证据的调研和最小原型，再决定桌面首版如何落地。以下是候选设计和验收清单，尚未选定支持版本、发布渠道或传输方式。

## 已核查的基线

- 基于 feat/effect-workspace-example 的 ce6d585。pnpm-lock.yaml 锁定 langium 4.5.0、vscode-languageserver 11.0.2。先核对接手分支是否已合入 TASK-52，语法与高亮必须来自同一版编译器。
- packages/statechart-compiler/langium-config.json 定义语言 ID statechart、扩展名 .sc。已有 syntaxes/statechart.tmLanguage.json，scopeName 为 source.statechart。沿用 langium:generate 产物，构建时复制并检查同步。另配 VS Code 的注释、括号、自动闭合规则。
- packages/statechart-compiler/src/language/main.ts 通过 createConnection、NodeFileSystem 与 startLanguageServer 启动。包的 ./lsp 指向 dist/language/main.mjs，导入会启动服务器，须在独立服务进程中运行。statechart-module.ts、module-symbols.ts、statechart-scope.ts、statechart-validator.ts 已实现作用域、同目录模块、重建和关闭缓冲后的回读。优先复用这些能力。
- 在仓库根 pnpm install --frozen-lockfile && pnpm run build:packages 后，启动 node packages/statechart-compiler/dist/language/main.mjs --stdio。以 examples/models/checkout 的 file URI 为 rootUri、capabilities 为空发送 initialize，实测增量同步、打开关闭、补全、引用、文档符号、定义、悬停、折叠、prepareRename/rename 等已声明，格式化、范围格式化、代码操作、类型定义未开启。shutdown/exit 正常。声明支持不保证每个 DSL 符号均能解析。参考 scripts/smoke-protocols.mjs 的 checkLsp 和 scripts/smoke-compiler.mjs。

- 子代理在 packages/statechart-compiler 下用 Node 26.15.0 和既有构建产物，调用 fork(new URL(import.meta.resolve('@stateclause/compiler/lsp')), ['--node-ipc'], { execArgv: [] })。initialize(rootUri: null)、initialized 后 didOpen examples/models/basics/traffic-light.sc，收到 0 诊断。在零基 line 15、character 8 请求 textDocument/definition，返回本文件 NEXT 声明 3:4–3:8。shutdown/exit 码 0。尚未在 VS Code 宿主或 VSIX 实测。module-symbols.ts 中 NamedTypeRef 等仍以字符串表示，需按引用种类测试导航。
- 已安装的 langium@4.5.0 声明 engines.node 为 ^22.22.2 || ^24.15.0 || >=26。检查目标宿主实际 process.versions.node。编译器使用 unbundle，单拷 main.mjs 会缺失相对模块。syntaxes 已在 files 中但未单独导出，可由公开 ./package.json 定位随包资源，或评估新增受控资源出口。

## 必查的一手来源与调研方法

1. 下载并解包官方 generator-langium@4.5.0，记录 npm 版本、gitHead、具体文件与实际命令，必要时在临时目录生成同版本工程作对照。源码固定版本 https://github.com/eclipse-langium/langium/tree/dc0cf2be7698ee6ad3e5c6f80c74886c212687ac/packages/generator-langium/templates/packages/extension ，包 https://registry.npmjs.org/generator-langium/-/generator-langium-4.5.0.tgz 。
2. 对照模板 package.json、language-configuration.json、src/extension/main.ts、esbuild.mjs 及服务端入口。模板使用 VS Code ^1.123.0、vscode-languageclient ~12.0.0，run/debug 使用 IPC，context.asAbsolutePath 定位服务，等待 client.start()，停用时 stop()。双入口打包、外置 vscode、预打包复制 TextMate 是可验证的起点。版本与工具均需在本仓实测后采用。
3. 阅读 https://code.visualstudio.com/api/language-extensions/language-server-extension-guide 、https://code.visualstudio.com/api/working-with-extensions/bundling-extension 和 https://code.visualstudio.com/api/working-with-extensions/testing-extension 。交付一张对照表，逐项列出官方行为、仓库现状、可直接复用处、偏差原因和验证命令。记录失败方案及错误，避免自行猜测 API。

## 原型要回答的问题

- 比较官方 Node IPC 与现有 stdio。前者验证 --node-ipc 真正握手，后者验证 stdio 参数、日志通道和退出。检查 VS Code 扩展宿主内置 Node 与仓库 Node 26、编译器 ESM、模板 CJS 的兼容性，实测 import.meta、动态加载与资源查找。给出最低 engines.vscode 与客户端、服务端、宿主 Node 的版本矩阵。
- 决定扩展包目录、私有工作区依赖和构建顺序。比较用公开 @stateclause/compiler/lsp 作为第二打包入口与随包附带服务及运行依赖。依据 VSIX 内容、冷启动、依赖完整性和维护成本选型。不得依赖全局 CLI、开发机绝对路径、pnpm 软链或项目内任意可执行命令。只有完整打包依赖后才考虑禁用 vsce 的依赖收集。
- 核对 .sc 与 Scala 脚本、SuperCollider 等文件关联的冲突。验证用户 files.associations 优先级，选择器按 language 和 scheme 限定，避免抢占其他语言。验证打开单文件、无工作区、多根工作区、未信任工作区和跨平台路径。调研未保存文档使用何种 URI，明确首版支持边界。
- 首版建议聚焦桌面本地文件。Web/远程宿主、专用格式化、语义高亮、预览图、编译命令、Marketplace 发布和签名另行评估。明确不在开文件时执行工作区脚本或自动生成文件。

## 建议验收与交接材料

- [ ] 提交可复跑的调研记录、上游版本链接、取舍与最小原型。记录安装、构建、F5 调试、测试、打包及离线安装命令，标注验证过和未验证的平台。
- [ ] 用 @vscode/test-electron 或官方同等测试启动 Extension Development Host，实测激活、语法着色、错误范围、编辑修复后诊断清除。对补全、悬停、文档符号、跳转、引用和重命名逐项记录真实结果与未实现项。
- [ ] 使用 examples/models/checkout 双文件和临时冲突夹具验证同目录共享、跨目录隔离、未保存修改、关闭回滚、新增/改名/删除文件。若子机名字未建模为可导航引用，记录限制，另用可解析的引用验证跳转。
- [ ] 连续打开多个文档、重载窗口、停用与服务异常退出后检查无重复客户端、悬挂进程和残留诊断，错误可从输出通道定位。
- [ ] 枚举 VSIX 内客户端、服务端、语法和配置，在无仓库依赖的全新用户目录安装并打开夹具，验证同一条诊断链路。保留原有 stdio、MCP 和浏览器隔离测试，运行 pnpm run verify 与 node scripts/check-generated.mjs。CI 需要图形环境时说明 Linux 虚拟显示与 Windows 验证方式。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 记录上游对照、实际版本、构建调试与离线安装方法，扩展复用同版 LSP 和高亮。
- [x] #2 真实开发宿主与隔离安装 VSIX 实测诊断、编辑、导航、语言关联及生命周期，记录限制。
- [x] #3 完整 verify、漂移与独立审查通过。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
核对 generator-langium 4.5.0 模板和官方文档，优先 Vite+/Rolldown，保留 esbuild 禁用脚本策略。测 Electron 内置 Node、IPC 及 ESM 互操作。实现双入口和 TextMate，真实扩展宿主与隔离安装 VSIX 验收，独立审查。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
核对 generator-langium 4.5.0 模板与官方语言服务、打包、测试指南。选用 Vite+ 双入口，ESM 服务通过 Node IPC 运行。真实 VS Code 1.151.1 Linux x64，Electron Node 24.22.3。开发宿主实测多根未信任工作区、同目录共享和未保存子机改名，真实安装的 VSIX 还需复验重载。独立审查发现 README 清单漏列、跨文件诊断等待不足，已补充。事件可跳转，子机定义跳转为 0，打开 payment.sc 查文档符号可定位，待裁定范围已登记 DRAFT-11。

复审 6025823 通过。最终 VSIX 在 Code 1.151.1 上实测未信任双根工作区、独立安装空窗口与重载、文本关联优先级、TextMate、迁移诊断范围和编辑清除、撤销、增删移动、异常中断重启、退出无存活服务。切换语言明确触发文档关闭。内置测试模式重载会中止测试，安装模式改用临时观察扩展，重载前后各通过一次。事件定义 1、引用 2、重命名 2、补全 1、文档符号 2、悬停 0。Linux verify 685/685，24/24；最终补充未信任断言后宿主脚本和 vp check 通过，干净检出 check-generated 通过。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
本地未签名桌面 VSIX 0.1.0，调研及复现见 docs/VSCODE.md。DRAFT-11 待裁定子机导航范围，PaymentFlow 暂无直接跳转，可在 payment.sc 查文档符号。未测最低宿主 1.150、Windows、macOS 或远程环境。未发布。
<!-- SECTION:FINAL_SUMMARY:END -->
