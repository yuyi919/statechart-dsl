---
name: vite-plus-workflow
description: "配置、审计、迁移、升级或排查 Vite+（vp）工作区。用于 Vite+ setup、audit、migration、任务图与缓存（task graph and caching）、检查、测试、构建、Git hooks 和 CI。仅使用 Vite 或 Vitest 不触发。"
license: MIT
---

# Vite+ 工作流

## 核对工具链

1. 确认当前目录和目标应用。若仓库根目录有 `AGENTS.md` 或目标目录有补充说明，先核对适用约定。按需查阅已有的 README、贡献指南。
2. 从清单、脚本、锁文件、运行时版本声明、工作区配置和 CI 中确认包管理器、安装命令与实际 Vite+ 版本。优先使用项目锁定的 CLI。全局 `vp` 可能是不同版本。
3. 以 pnpm 为例，运行 `pnpm exec vp toolchain` 和 `pnpm exec vp <command> --help` 确认工具与参数。下文的 `vp`、`vpx` 均使用项目实际调用方式。
4. 版本相关行为优先查安装包随附的文档和本地 CLI，再对照 [Vite+ 官方文档](https://viteplus.dev/guide/)。在较早版本中使用新版示例前核实支持情况。

## 按目标选择流程

- **审计或修复**。先记录现有检查结果。仅审计时不运行迁移、不更新依赖。按实测故障、条件性风险、可选改进和有意省略分类，只报告有依据的项目。
- **新建**。在空目录中使用目标版本的 `vp create`，先从帮助核对模板和选项。
- **迁移或升级**。在隔离工作区中选择匹配版本的[迁移](https://viteplus.dev/guide/migrate)或[升级](https://viteplus.dev/guide/upgrade-project)流程。记录原有检查，审查生成差异和依赖图，保留自定义 hooks 与发布行为，复跑相同检查。避免顺带更换包管理器或安装全局 CLI。

审计时按“分类、证据、影响、下一步”简述每项发现。例如：

> 条件性风险。CI 只运行 `vp check`，目标包还定义了测试脚本。若没有独立测试任务，行为回归可能漏检。核对其余工作流和测试报告。

## 核对命令与配置

- 区分内置命令（`vp check`、`vp test`、`vp build`）与脚本或任务（`vp run <task>`）。同名 `build` 脚本可能包含额外步骤。
- 确认工作目录。版本支持时，用 `vp -C <app> build` 对目标应用执行内置命令，或用 `vp run --filter <selector> build` 触发脚本。检查递归计划选中的包，缺少构建脚本的包可能按设计跳过。
- 在工作区根目录维护共享 lint 和格式化规则，按范围覆盖。将应用专属开发和构建插件留在应用配置。单独确认哪个测试配置负责收集测试。
- 从根目录执行根级静态检查。Vite+ 1.10.0 的 `vp check` 需要同时启用 `lint.options.typeAware` 和 `lint.options.typeCheck` 才会通过 Oxlint 检查 TypeScript 类型。必要时分别验证格式、lint 和类型。仅在需要改写文件时使用 `--fix`。
- 单独执行测试。CI 中避免监听模式，涉及浏览器行为时使用真实浏览器验证。
- 支持时用 `vpx ./path/to/script.ts` 运行本地 TS 文件。区分文件路径和包名，避免隐式下载，明确说明安装和锁文件变更。

## 工作区任务与验证

涉及 Turbo 迁移、目标选择、依赖关系、常驻任务或缓存时，读[任务编排](references/task-orchestration.md)。引入缓存或缩小 CI 范围前，核对计划，至少验证一次干净环境下的定向运行和一次依赖变更后的运行。

涉及包别名、Git hooks、CI 缓存、浏览器测试提供方或制品分发时，读[集成检查](references/integrations.md)。

1. 在干净环境中按锁文件安装，执行项目约定的静态检查、测试和实际应用或包的构建脚本。
2. 版本支持时用 `vp test list --filesOnly` 核对测试收集范围，用 `vp run --dry-run` 核对任务、工作目录和依赖。
3. 冒烟验证实际交付物，包括自定义制品和公开导出。分别说明本地结果、CI 观察和未执行的验证。

[MIT 许可](LICENSE)
