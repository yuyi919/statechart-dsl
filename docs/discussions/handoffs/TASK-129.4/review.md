# TASK-129.4 独立审查 · AOT 独立分发

OPEN · 基线 `e67a713`。仅记录审查计划，尚未接收候选提交。

## 验收与反例

按 EMIT-PKG 从同一最小模块生成包，在仓外两个空消费目录用 npm 和 pnpm 分别安装、类型检查并运行 Actor，核对状态迁移和模块解析位置。

排除父目录 node_modules、工作区链接和仓内隐含脚本。核对版本、包入口、运行依赖、生成文件与宿主绑定的归属。

## 判退与交接

任一链路依赖本仓提升、跳过类型或运行检查、需要未说明的准备步骤或对外发布时退回。

收到通知后先读同目录 `development.md`，再独立核查提交差异、调用方与实测。若交接不足以定位改动或复现验收，退回开发补证。每轮记录候选版本、命令、结果、风险、判定和下一棒要求。

## 第一轮初审 · PASS

独立初审者已先读同目录 `development.md`，对照 `e67a713` 至候选 `5cf2494` 中的 `04cf35f`，核查 `docs/EMIT-PKG.md`、任务记录与 `packages/statechart-compiler/src/cli/write-package.ts` 的 peer、打包出口及写入边界。没有修改发射器或清单。

- **AC 1 通过**。在 Linux，Node 26.15.0、npm 11.19.1、pnpm 12.29.0 下，从仓库根按开发记录的 awk 命令提取手册“在独立 npm 和 pnpm 项目中消费同一归档”完整 Bash 段交给 Bash。工作区构建 7/7，单次发射及打包，归档仅含清单和两个 dist 文件。仓外新建的两个宿主分别生成对应锁文件，严格检查通过，均输出 `Open done Ada`。
- **AC 2 通过**。在各宿主运行下列命令，三个依赖均解析到本宿主 node_modules。按开发记录运行两条 cmp，JS 和声明均一致。将其两个反例合并至同一 negative.mts（仅保留一次导入），两端均报缺少动作组 TS2741、动作返回数字 TS2322，符合文中宿主责任说明。

```bash
node --input-type=module -e 'for(const name of ["@example/gate","xstate","typescript"])console.log(import.meta.resolve(name))'
./node_modules/.bin/tsc --strict --noEmit --module NodeNext --target ES2023 negative.mts
```

与 129.5 共跑 `pnpm exec vp test run tests/docs-drift.test.ts packages/statechart-compiler/tests/{emit-pkg,live-machine,live-machine-differential}.test.ts`，4 文件 48/48。两份手册与 docs-drift、emit-pkg 测试的定向 `pnpm exec vp check` 通过。无阻塞。仅验证默认 Pure 本地归档，未发布，未覆盖 Effect。请终审用新目录复跑原文并核对相同归档及两份锁文件。

## 五项合并补验 · PASS

独立初审在 `0d3b48b` 重跑同目录开发交接中的手册提取命令及完整脚本。新编译器在单次发射、构建和打包后仍仅列出三项归档内容。npm 和 pnpm 各自安装、严格检查、触发 `OPEN`，均打印 `Open done Ada`。诊断与编辑器变更没有改变本例的宿主接口。范围同第一轮，终审可按原命令复核。
