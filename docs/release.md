# 版本、日志与发布

唯一的 npm 发布目标是 `@stateclause/compiler`。私有包 `stateclause` 对应 VS Code 扩展，只分发 VSIX。其余内部库、应用和示例均保留 `private: true`，在 [Changesets 配置](../.changeset/config.json) 的 `ignore` 中逐个列名。新增工作区时同步核对分类。

## 日常 PR

从最新 `master` 拉分支，按[开发约定](../CONTRIBUTING.md)安装依赖。在根目录运行 `pnpm run changeset`，选包和版本级别，再写一段面向使用者的变更及迁移说明。把新建的 `.changeset/*.md` 和改动一起提交。纯内部改动可跳过。用 `pnpm run changeset status --verbose` 检查合并后的升版计划。

- 编译器的修复选 patch，向后兼容的新功能选 minor，破坏兼容的变更明确标出迁移方式并评审版本级别。
- 扩展内嵌语言服务，通过 `workspace:*` 依赖编译器。编译器升版时扩展会自动跟随一次 patch，日志记录依赖更新。若有面向编辑器用户的改动，同时选择 `stateclause` 并写明影响。仅改扩展时只选它。
- 两个包使用各自的版本号和 `CHANGELOG.md`。Changesets 允许私有扩展升版但不为其打 npm 标签。相同发版中同一包的多个变更合并为一次升版。首次生成编译器日志后，后续 npm 包也会带上该文件。

## npm 制品预检

仓库构建使用 Node `>=26.15 <27` 和锁定的 pnpm。外部用户只安装编译器，运行时范围与 Langium 4.5 一致，支持 `^22.22.2 || ^24.15.0 || >=26`。升级 Langium 或构建目标时，在各系列的最低版本上复测已安装的包。`stateclause` 是 `statechart-cli` 的同入口别名，保留 `statechart-lsp` 和 `statechart-mcp`。命令和服务用法见[安装指南](../packages/statechart-compiler/README.md)。

`pnpm run check:pack` 先构建，再用 `pnpm --filter @stateclause/compiler pack` 生成临时 tarball。需要系统 `tar` 及依赖缓存或网络。校验清单、许可证、文件范围和入口后，在隔离项目安装归档，运行两种命令名、README 模型、Node 与浏览器 API、LSP 和 MCP 冒烟。预演和正式发布都先执行此检查。

根入口、`./browser`、`./cli`、`./lsp` 和 `./mcp` 都先声明 `types`，再提供 `import` 与 `default`。`check:pack` 核对归档中每个目标，使用 TypeScript 的 NodeNext 和 Bundler 解析方式编译安装后的消费示例。它还将 `@stateclause/compiler/browser` 的全部导出及依赖打成单个压缩 IIFE，在日志中记录字节数和 gzip 大小。该数据排除演练页和示例源码，用于跟踪变化，暂不设置硬上限。

## 发布编译器 Beta

在 GitHub Actions 选择 [Publish compiler beta](../.github/workflows/publish.yml) → **Run workflow** → `master`。**一次手动触发就会公开发布**，无需在 npm 二次审批。推送、PR 和其他分支不会发包。同一时间只运行一次发布。工作流须先合入默认分支。

### 首次配置

在 npm 的 `@stateclause/compiler` 设置中添加 [GitHub Actions Trusted Publisher](https://docs.npmjs.com/trusted-publishers/)。Owner 填 `yuyi919`，Repository 填 `stateclause`，Workflow filename 填 `publish.yml`，Environment 留空。勾选 **Allow npm publish**，不用勾选 **Allow npm dist-tag**。发布时由 `--tag beta` 设置标签。无需配置长期 npm 令牌。

### 本地预演

- `pnpm run beta:pack` 构建、审计并隔离安装候选包，保留 `dist/beta/stateclause-compiler-<版本>.tgz`。
- `pnpm run beta:dry-run` 还会对同一份归档执行 npm 发布预演。两个命令都要联网查版本，都不上传。预演无法验证 GitHub 的 OIDC 授权。

脚本从完整的 Changesets 计划读取编译器的目标正式版，取 npm 上该版本最大的 `beta.N` 再加一。首次从 `beta.0` 开始。例如目标为 `0.4.0`、已发 `0.4.0-beta.0` 时，候选为 `0.4.0-beta.1`。没有编译器升版计划、目标已过期或无法取得版本历史时停止。只在临时副本中写入 Beta 版本、源码提交号和安装说明，保留所有 Changesets、工作区版本与日志。

### 验证与失败处理

工作流先运行全量验证、生成物检查和 Beta 预演。摘要列出候选版本、提交和 SHA-512，归档保留 14 天。只有发布作业拥有 `id-token: write`。它核对归档和远端 `master`，用 npm OIDC 直接发布已验收的 tarball。最后从公网安装 `@stateclause/compiler@beta`，检查完整性、CLI 版本和两个 API 入口。试用时显式安装 `pnpm add -D @stateclause/compiler@beta`，后续 Beta 不主动移动 `latest`。

若发布超时或安装检查失败，先用 `npm view @stateclause/compiler@beta version dist.integrity --registry=https://registry.npmjs.org/ --prefer-online` 与运行摘要比对。已发布时只重跑失败的安装检查。重跑整条流程可能生成下一个版本。若主分支已更新且候选未上传，从最新 `master` 重新触发。

## 正式发版

1. 在独立的版本 PR 中运行 `pnpm run version-packages`。它消费 changeset、生成或更新对应包的日志和版本，再由 pnpm 刷新锁文件。检查差异，尤其是两份包清单、日志与被消费的记录。没有改动的包无需补空日志。
2. 运行 `pnpm install --frozen-lockfile` 和 `pnpm run verify`。提交版本 PR 的改动后，在干净工作树运行 `node scripts/check-generated.mjs` 和 `pnpm run release:dry-run`。后者在分支上预演公开发布，不上传。
3. 版本 PR 合并后，只有获授权的发布者才可在干净、与远端同步的 `master` 上登录 npm，核实 `@stateclause` 权限、版本与 registry，运行 `pnpm run release`。**该命令会真实发布编译器**。扩展单独升版时跳过此步。CI 不发布正式版。

工作区锁定的 pnpm 负责解析 `catalog:` 与 `workspace:*` 并打包。仅 Beta 工作流使用 npm 上传打好的归档。不要对源码目录运行 `npm publish` 或对整个工作区递归发布。

## 开发版 VSIX

[Development VSIX](../.github/workflows/vsix-dev.yml) 在 `master` 收到 `packages/statechart-compiler/**` 或 `apps/vscode/**` 下的改动时运行。也可在 GitHub Actions 选择 **Development VSIX → Run workflow**，选择要验证的分支。工作流进入默认分支后才有手动入口。

下载成功运行的 Artifact 并解压，按[安装说明](../apps/vscode/README.md)选取 `stateclause-<version>-dev.<short-sha>.vsix`。制品保留 21 天。开发标识只写入文件名，扩展内部仍使用清单版本。覆盖相同版本可用 `code --install-extension <文件路径> --force`。CI 不发布到 Marketplace。

在仓库根目录运行 `pnpm run vsix:dev /绝对路径/VSCode-linux-x64/code` 可复现 CI。无图形会话的 Linux 在命令前加 `xvfb-run -a`。先构建编译器和扩展，在开发宿主验收后核对 `vsce ls` 和 MIT 文本，打包到 `apps/vscode/` 并在隔离配置中安装、重载和复验。只需普通本地包时用 `pnpm --dir apps/vscode run vsix`，详见[桌面验收](VSCODE.md#复现实验)。
