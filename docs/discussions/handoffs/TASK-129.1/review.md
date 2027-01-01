# TASK-129.1 独立审查 · 解析诊断

OPEN · 基线 `e67a713`。仅记录审查计划，尚未接收候选提交。

## 验收与反例

同一组源码走 CLI 和浏览器入口，逐项核对无参宿主声明、invoke 空括号及 assign 漏逗号、嵌套左值、记录字面量的诊断码、范围、提示及修正结果。

对照合法多字段赋值、带参调用、构造器和原有 transition-guard-comparison。测试换行与注释是否使范围偏移或触发误报。

## 判退与交接

错误定位在无关右花括号、长候选列表淹没提示、修正建议无效、两端不一致或合法输入退化时退回。

收到通知后先读同目录 `development.md`，再独立核查提交差异、调用方与实测。若交接不足以定位改动或复现验收，退回开发补证。每轮记录候选版本、命令、结果、风险、判定和下一棒要求。

## 第一轮独立初审

先读本项 `development.md`，对照基线 `e67a713`、开发提交 `278eabe` 和五项候选 `0d3b48b`。检查手册、Changeset、测试与 `statechart-document-validator.ts`。识别依赖已消费词元归属，原文和生成文法未改动。记录值遮盖只在独立副本中进行，过滤目标错误前还要核对偏移、名称和状态作用域。

- AC 1 通过。空声明和调用选中括号对，含中文、表情和换行注释的输入定位正确。移除括号的无参写法与非空参数写法均合法。
- AC 2 通过。用构建后的浏览器入口另外验证相邻路径、算术和注释后的漏逗号、嵌套左值、空记录与多字段中的记录。单错分别返回专有码。两处记录同时出错时仍有后续解析和引用错误，符合开发交接所述的保守规则。先修第一处再检，避免掩盖独立错误。
- AC 3 通过。Node 26.15.0、pnpm 12.29.0 执行 `pnpm run build:packages` 后，运行开发记录末尾完整 Node 探针。离线 Chromium 156.0.8078.79 与 CLI 逐项比较 21/21 一致。复验额外输入时，在仓库根运行下段。

```js
import { validateStatechartSource as check } from "./packages/statechart-compiler/dist/browser.mjs"
const src =
  "machine Test { context { a: number b: number } events { GO } initial A state A { on GO -> End assign { ! } } final End }"
for (const body of [
  "a = ctx.b b = 2",
  "a = ctx.b + 1 b = 2",
  "a = 1 /* x */ b = 2",
  "a.b = 1",
  "a = {}",
  "a = 1, b = { k: 2 }",
  "a = { k: 1 }, b = { k: 2 }",
])
  console.log(body, (await check(src.replace("!", body))).diagnostics)
```

**PASS，交终审。** 上段使用 `node --input-type=module` 从标准输入执行。合并联测见下，诊断、结构及新守卫测试在两次运行均通过。两组运行时间重叠，分别 209/211 和 206/211，失败仅涉及 emit-pkg 和 code-actions 既有用例超时，串行复验另见 TASK-129.2 初审记录。终审请检查真实 Missing 保留和有效 Done 消除级联的差别，不依赖本机临时产物。

```bash
pnpm exec vp test run --maxWorkers 2 packages/statechart-compiler/tests/{diagnostic-codes,diagnostic-targets,code-actions,editor-feedback,lsp/guard-comparison,guard-editor,structure,outline-contracts,generate-target,guard-tools,live-machine,emit-pkg}.test.ts tests/docs-drift.test.ts
```

## 第二轮独立初审 · PASS，交隔离终审

已重读同目录 development.md、review.md 与 final.md。首轮初审未模拟 Changeset 被消费的中间状态。对照基线 `e67a713`、原开发 `278eabe`、退回起点 `fd04d96`、修订 `55510c3` 与本轮候选 `1937e89`。本项仅修正记录，保留版本和链接检查规则。

```bash
set -eo pipefail
for CHECK_REF in fd04d96 1937e89; do
  export CHECK_REF
  sed -n '/^python3 - /,/^PY$/p' docs/discussions/handoffs/TASK-129.1/development.md | bash -e
done
unset CHECK_REF
git show 278eabe:.changeset/smart-grapes-occur.md
```

旧版独立应用与升版前通过，临时副本执行 version-packages 成功后及仅撤回四个交付文件时，都指向同一失效的 Changeset 链接。新版四态 4/4，消费后文件确已消失，历史命令仍可读到两个包的 patch。恢复树与候选相同。AC 1 至 3 沿用首轮诊断证据，本轮重新构建后的五文件组合回归 83/83，命令见父项复审。未发布，版本操作只在副本内执行。终审请在未升版候选上重新验证上述四态，核对保留历史且无需恢复已消费文件。
