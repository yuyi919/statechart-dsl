# TASK-129.1 终审 · 宿主括号与赋值诊断

**第一轮 PASS。允许核销 AC 1、2、3。无 DoD 条目。** 我在新建的隔离工作树中负责最终审查，完整对读本目录的 [development.md](development.md) 和 [review.md](review.md)，并回读 CLI 记录（In Progress）。基线 `e67a713`，开发 `278eabe`，初审 `79e109e`，独立复验起点为整合提交 `68ce554e87e0c646be98b7ed30b34451e3a58dd8`，含 TASK-130、132。

## 核销证据

- **AC 1**　`packages/statechart-compiler/src/language/statechart-document-validator.ts` 的 `transitionHint` 用词元和前一叶节点区分声明、调用和构造器。单错时 `empty-host-parameters` 与 `empty-host-arguments` 选中括号及其中的换行和注释，提示可改为裸名。另试带 `requires Auth` 的动作、有默认体的守卫、Actor、内部事件、通知与延迟六种空括号声明，均只标出 `()`。无参裸名和带实参调用通过。
- **AC 2**　漏逗号、嵌套左值、记录值分别得到 `missing-assign-comma`、`nested-assign-target`、`assign-record-literal`。检查了 `recordDiagnostics` 对副本的等长替换、重新解析和相同偏移下目标名称与作用域的复核。另用下方十种组合验证，真实 `Missing` 在五例中都保留，合法 `DONE` 无虚假引用错误。修好赋值且目标正确时零诊断。构造器、零参子机括号与多字段赋值合法，比较仍仅标出 `==`，返回 `transition-guard-comparison`。
- **AC 3**　重建后的 CLI、Langium 与浏览器 API 通过 `tests/diagnostic-codes.test.ts` 的范围、严重性及原始候选列表断言，离线 Chromium 156.0.8078.79 与 CLI 的 16 反例和 5 正例逐项一致。入口经 `statechart-module.ts` 注入同一校验器，CLI 和浏览器沿用 `runtime/diagnostics.ts` 的 UTF-16 行列转换。文法、执行语义及合法示例写法未改。未发现同时合入的宿主与回放检查干扰本项。

## 独立复验与边界

Linux，Node 26.15.0、pnpm 12.29.0、Vite+ 1.10.0。仓库根运行以下命令。构建 7/7，边界扫描新增和过期项均为 0，受管生成物无差异。专项 16 文件 313/313，含文档检查，定向静态检查通过。两份输入中的浏览器探针均重跑。第二条探针中两个错误记录同时出现时仍可能保留后继语法及引用诊断，须先修首错再检查。

````bash
set -eo pipefail
pnpm run build:packages
pnpm exec vp run audit:boundaries
node scripts/check-generated.mjs
pnpm exec vp test run --maxWorkers 1 packages/statechart-compiler/tests/{diagnostic-codes,diagnostic-targets,editor-feedback,code-actions,numeric-editor,count-editor,live-machine,guard-editor,child-validation,io-ir,error-binding,formatter,control-validation}.test.ts tests/architecture tests/workspace.test.ts tests/docs-drift.test.ts
pnpm exec vp check --deny-warnings packages/statechart-compiler/src/language/statechart-document-validator.ts packages/statechart-compiler/tests/diagnostic-codes.test.ts docs/DSL-SYNTAX.md .changeset/smart-grapes-occur.md
d=docs/discussions/handoffs/TASK-129.1
sed -n '/^node --input-type=module/,/^JS$/p' "$d/development.md" | bash -e
sed -n '/^```js$/,/^```$/p' "$d/review.md" | sed '1d;$d' | node --input-type=module
````

复核级联时，用 `node --input-type=module` 在根目录执行以下代码。初次检查误把真实缺失目标引起的 `unreachable-state` 警告当成了虚假的引用错误。下方只对错误级别判断，仍保留警告。

```js
import assert from "node:assert/strict"
import { validateStatechartSource as check } from "./packages/statechart-compiler/dist/browser.mjs"
const src =
  "machine M { input { x: { count: number } } context { obj: { count: number } = input.x y: number } events { GO(obj: { count: number }) } initial S state S { on GO -> DONE assign { ! } } final DONE }"
for (const target of ["DONE", "Missing"]) {
  for (const body of [
    "obj = { count: 1 }",
    "obj = event.obj",
    "obj . /*x*/ count = 1",
    "obj = event.obj /*🧭*/ y = 2",
    "obj = event.obj, y = 2",
  ]) {
    const { diagnostics } = await check(src.replace("!", body).replace("-> DONE", "-> " + target))
    assert.equal(
      diagnostics.some((d) => d.message.includes("Missing")),
      target === "Missing",
    )
    assert.ok(!diagnostics.some((d) => d.severity === "error" && d.message.includes("DONE")))
  }
}
```

前一轮并发门禁的九项失败未涉及诊断专项，文档链接失败定位在 TASK-130 旧记录。整仓门禁和其他超时项目的归属见父项终审。本项仅授权核销上述三条，未代改任务记录。

## 最新裁决 · 集成补验后 RETURN 给开发

**本裁决取代上方第一轮 PASS。暂不核销 AC 1、2、3。无 DoD。** 第一轮的诊断验证仍有效。父项集成补验在同一候选 `68ce554` 暴露了交接记录对临时文件的依赖，影响独立撤回以及仓库规定的版本流程。需本项开发棒修改自己的记录，由初审棒复验，再提交隔离终审。

[开发记录](development.md)第 12 行把 `.changeset/smart-grapes-occur.md` 作为相对链接。按 [版本流程](../../../release.md) 使用 Changesets 正常消费该文件后，`tests/docs-drift.test.ts` 第 56 行即因链接不存在而失败。在临时副本运行以下命令，版本变更前选中的 1 项通过，版本命令成功，变更后同一项失败。未对工作树版本或锁文件做任何更改，也没有发布。

```bash
set -e
candidate=68ce554
copy=$(mktemp -d)
git archive "$candidate" | tar -x -C "$copy"
(
  cd "$copy"
  pnpm install --offline --frozen-lockfile
  pnpm exec vp test run --maxWorkers 1 tests/docs-drift.test.ts -t 'repository docs contain no broken relative Markdown links'
  pnpm run version-packages
  test ! -e .changeset/smart-grapes-occur.md
  pnpm exec vp test run --maxWorkers 1 tests/docs-drift.test.ts -t 'repository docs contain no broken relative Markdown links'
)
```

实际副本经临时索引 `read-tree`、`checkout-index` 展开，以上用相同候选的归档即可复核。父项另用反向补丁撤回 `278eabe` 的产品、测试、指南和 Changeset，保留历史交接与 Backlog，同样触发此断链。

**整改及复验范围**　请保留文件名与开发提交作为历史定位，把会被工具消费的文件改为可移植的代码格式路径。无需改变 Changeset、版本脚本、校验器或链接检查。用修正后的候选替换上方版本号，复验消费前后均通过，并与父项共同验证仅撤回本项交付内容时的链接检查。仅改交接记录时沿用第一轮功能证据。
