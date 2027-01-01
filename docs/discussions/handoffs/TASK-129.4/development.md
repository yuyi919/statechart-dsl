# TASK-129.4 开发交接 · 独立包分发

## 范围与决定

共同基线 `e67a713`，开发分支上一个提交 `5036b5f` 仅影响 Live 示例及其回归。本项独立修改 [EMIT-PKG 的 npm 与 pnpm 消费示例](../../../EMIT-PKG.md#在独立-npm-和-pnpm-项目中消费同一归档) 和交接记录。未修改发射器、生成物或工作区清单。保留 In Progress，两条 AC 等待最终独立审查。

在同一个仓外临时目录下分开放置最小模块、生成包和两个消费项目。只执行一次 `emit-pkg` 和一次打包，避免比较两个不同制品。两个宿主都显式声明同一相对路径的归档、精确 peer 和检查工具，安装时禁用生命周期脚本，运行各自的 `./node_modules/.bin/tsc`。宿主动作用块体，验证实参、调用次数、状态和完成标志。

## 复现与实测

Linux、Node 26.15.0、npm 11.19.1、pnpm 12.29.0、编译器 0.3.0（当前工作区构建）、Vite+ 1.10.0、TypeScript 7.1.2、XState 6.0.0-beta.14。在仓库根执行以下命令。首段提取并执行手册原文，含锁定安装和编译器构建。需要 Bash、tar 和可用的缓存或网络。保证临时目录位于工作区外。

````bash
script=$(mktemp)
awk '/^## 在独立 npm 和 pnpm 项目中消费同一归档$/{section=1} section && /^```bash$/{code=1;next} code && /^```$/{exit} code' docs/EMIT-PKG.md > "$script"
test -s "$script" && bash "$script"
pnpm exec vp test run tests/docs-drift.test.ts
pnpm exec vp test run packages/statechart-compiler/tests/emit-pkg.test.ts
pnpm exec vp check docs/EMIT-PKG.md packages/statechart-compiler/tests/emit-pkg.test.ts tests/docs-drift.test.ts
````

- **AC 1**。原文在全新目录运行，构建 7/7。两个宿主分别产生 `package-lock.json` 和 `pnpm-lock.yaml`，严格 NodeNext 检查均通过，各打印一次 `Open done Ada`。文档测试 9/9（含上一个提交的 Live 测试），打包测试 15/15。定向格式、lint 和类型检查通过。仅把 Markdown 传给 `vp check` 时没有可 lint 的文件，因此检查命令同时传入测试文件。
- **AC 2**。归档只有 `package.json`、`dist/index.mjs`、`dist/index.d.mts`。两处安装的 JS 和声明均与生成包逐字节相同。实际解析的工厂、XState 和 TypeScript 均位于各自宿主的 `node_modules`，未安装编译器和 Vite+。手册列出了精确版本、生成物归属和公开根入口。构建提示 TypeScript Go 仍属实验性，安装后的声明经两次真实检查。

## 反例与复审重点

进入原文打印的临时目录，分别在 `npm-host` 和 `pnpm-host` 执行以下命令。前两条应成功，最后两次类型检查应各自失败，分别为 TS2741（缺少必填动作组）和 TS2322（返回数组长度）。两个宿主实测一致。

```bash
cmp node_modules/@example/gate/dist/index.mjs ../gate/dist/index.mjs
cmp node_modules/@example/gate/dist/index.d.mts ../gate/dist/index.d.mts
printf 'import { implementGate } from "@example/gate"\nimplementGate({})\n' > missing.mts
printf 'import { implementGate } from "@example/gate"\nconst names: string[] = []\nimplementGate({actions:{record: name => names.push(name)}})\n' > wrong-return.mts
./node_modules/.bin/tsc --strict --noEmit --module NodeNext --target ES2023 missing.mts
./node_modules/.bin/tsc --strict --noEmit --module NodeNext --target ES2023 wrong-return.mts
```

这里验证默认 Pure 归档的本地消费，未发布、未尝试 Effect、其他平台或最低 Node 版本。复核时请确认目录为空且无上层 workspace，脚本末尾出现两次预期输出。整仓验证由整合阶段负责。
