# 版本、日志与发布

唯一的 npm 发布目标是 `@stateclause/compiler`。私有包 `stateclause` 对应 VS Code 扩展，只分发 VSIX。其余内部库、应用和示例均保留 `private: true`，在 [Changesets 配置](../.changeset/config.json) 的 `ignore` 中逐个列名。新增工作区时同步核对分类。

## 日常 PR

从最新 `master` 拉分支，按[开发约定](../CONTRIBUTING.md)安装依赖。在根目录运行 `pnpm run changeset`，选包和版本级别，再写一段面向使用者的变更及迁移说明。把新建的 `.changeset/*.md` 和改动一起提交。纯内部改动可跳过。用 `pnpm run changeset status --verbose` 检查合并后的升版计划。

- 编译器的修复选 patch，向后兼容的新功能选 minor，破坏兼容的变更明确标出迁移方式并评审版本级别。
- 扩展内嵌语言服务，通过 `workspace:*` 依赖编译器。编译器升版时扩展会自动跟随一次 patch，日志记录依赖更新。若有面向编辑器用户的改动，同时选择 `stateclause` 并写明影响。仅改扩展时只选它。
- 两个包使用各自的版本号和 `CHANGELOG.md`。Changesets 允许私有扩展升版但不为其打 npm 标签。相同发版中同一包的多个变更合并为一次升版。

## 发版

1. 在独立的版本 PR 中运行 `pnpm run version-packages`。它消费 changeset、生成或更新对应包的日志和版本，再由 pnpm 刷新锁文件。检查差异，尤其是两份包清单、日志与被消费的记录。没有改动的包无需补空日志。
2. 运行 `pnpm install --frozen-lockfile` 和 `pnpm run verify`。提交版本 PR 的改动后，在干净工作树运行 `node scripts/check-generated.mjs` 和 `pnpm run release:dry-run`。后者在分支上预演公开发布，不上传。
3. 版本 PR 合并后，只有获授权的发布者才可在干净、与远端同步的 `master` 上登录 npm，核实 `@stateclause` 权限、版本与 registry，运行 `pnpm run release`。**该命令会真实发布编译器**。扩展单独升版时跳过此步。CI 不执行发布。

编译器的打包和发布均交给工作区锁定的 pnpm 处理 `catalog:` 与 `workspace:*`，直接针对编译器目录。不要用 `npm publish` 或对整个工作区递归发布。
