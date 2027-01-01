# TASK-129.4 终审 · 同一归档的 npm 与 pnpm 消费

**第一轮 PASS。允许核销 AC 1、2，无 DoD 条目。** 我在新工作树独立终审，完整对读本项的 [development.md](development.md) 和 [review.md](review.md)，回读任务为 In Progress。共同基线 `e67a713`，开发提交 `04cf35f`，初审及合并补验 `75144f1`、`4c1b439`。本轮整合起点 `68ce554e87e0c646be98b7ed30b34451e3a58dd8`，含 TASK-130 与 TASK-132。

## 裁定

- **AC 1**　完整执行[手册的 Bash 段](../../../EMIT-PKG.md#在独立-npm-和-pnpm-项目中消费同一归档)。一份 Gate，一次 emit-pkg，一次构建打包。归档本轮 SHA-256 为 `e7b7688d4806aec9a6f29d04f6df2d601effd802bfc1ce8d9535af254273f138`，仅作为本次复核标识。两个仓外空项目各自安装同一文件，分别有 package-lock.json、pnpm-lock.yaml。各自的 tsc 以严格 NodeNext 配置通过，两个 Actor 都只记录一次 Ada，输出 `Open done Ada`。取消 NODE_PATH 后重跑一致。
- **AC 2**　核对 `packages/statechart-compiler/src/cli/write-package.ts` 中默认包的清单、写入检查和导出，`package-layout.ts` 仅处理生成模板排版。实际归档只有 package.json、dist/index.mjs 与 dist/index.d.mts，两份安装的 JS 和声明均与打包前一致。根入口指向 dist/index.mjs，唯一运行时 peer 为 XState 6.0.0-beta.14。工厂、XState 和 TypeScript 均解析到各自项目的 node_modules，编译器及 Vite+ 在宿主不可解析。父目录无 node_modules。手册区分了生成文件和宿主实现，禁用安装脚本后仍可复现。
- 两端分别验证删除动作组报 TS2741、动作直接返回 push 的长度报 TS2322。按初审合为同一个 negative.mts 后也同时得到两条诊断。另从 JS 调用空绑定，两端都拒绝并指出 `Gate requires actions.record`。整合候选没有改变默认 AOT 发射器或此工厂的绑定约定。

## 复核方式及限制

Linux、Node 26.15.0、npm 11.19.1、pnpm 12.29.0、编译器 0.3.0、Vite+ 1.10.0、TypeScript 7.1.2。安装可用缓存或网络。先在仓库根执行以下命令，临时目录由手册脚本创建并打印。生成器构建 7/7。定向检查、受管生成物检查通过。四文件 48/48，含此前并发门禁超时的 Web 示例整批发射和双入口别名测试。保留原时限。

````bash
set -eo pipefail
awk '/^## 在独立 npm 和 pnpm 项目中消费同一归档$/{section=1} section && /^```bash$/{code=1;next} code && /^```$/{exit} code' docs/EMIT-PKG.md | bash
node scripts/check-generated.mjs
pnpm exec vp check docs/EMIT-PKG.md packages/statechart-compiler/tests/emit-pkg.test.ts tests/docs-drift.test.ts docs/LIVE-MACHINE.md
pnpm exec vp test run --maxWorkers 1 packages/statechart-compiler/tests/{emit-pkg,live-machine,live-machine-differential}.test.ts tests/docs-drift.test.ts
````

将 `stage` 设为脚本打印的目录。在两宿主中分别执行开发记录末段的 cmp 和类型反例，后两条应失败。再用下列命令核对清单、安装路径和 JS 绑定检查。

```bash
tar -xOf "$stage/gate.tgz" package/package.json
for host in npm-host pnpm-host; do
  (
    cd "$stage/$host"
    env -u NODE_PATH node main.mts
    node --input-type=module <<'JS'
import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import { implementGate } from "@example/gate"
for (const name of ["@example/gate", "xstate", "typescript"]) {
  assert.ok(fileURLToPath(import.meta.resolve(name)).startsWith(process.cwd() + "/node_modules/"))
}
for (const name of ["@stateclause/compiler", "vite-plus"]) assert.throws(() => import.meta.resolve(name))
assert.throws(() => implementGate({}), /Gate requires actions.record/)
JS
  )
done
```

范围限于本地默认 Pure 包及上述版本。没有发布，也未将此结论外推至其他平台、Effect 包或更低 Node 版本。
