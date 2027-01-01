# TASK-129 独立审查 · 汇合验收

OPEN · 基线 `e67a713`。仅记录审查计划，尚未接收候选提交。

## 验收与反例

逐项核对五组开发与审查证据，按提交定位改动及回退范围。汇合后重跑整体校验，抽取手册命令和示例，核对合法语法、诊断、MCP 错误分类与宿主接口。

让同一个守卫错误依次经过解析器和编辑器，检查修复后工具返回及执行结果。检查某一子项单独回退时其余项是否依赖被移除的代码。

## 判退与交接

任一子项仍有阻塞、只有分支验证而缺汇合证据、工具字段或调用契约回退，均退回。

收到通知后先读同目录 `development.md`，再独立核查提交差异、调用方与实测。若交接不足以定位改动或复现验收，退回开发补证。每轮记录候选版本、命令、结果、风险、判定和下一棒要求。

## 第一轮独立初审 · PASS，交隔离终审

先读父项 `development.md`，再对照先前逐项通读的 TASK-129.1 至 TASK-129.5 开发与初审记录，回查交接限制、验收结果及 CLI 记录。共同基线 `e67a713`，父开发实测版本 `a253edb`，交接提交 `22a1227`，本轮候选 `025c99f`。与开发实测版相比仅增加父项记录和初审文档。与初审五项版 `0d3b48b` 相比产品、测试、脚本和手册无差异，沿用已在此树重建并验证的包。

### AC 1 通过

开发记录列出的五个普通提交与实际写入一致。各项独立证据见同级目录 TASK-129.1 至 TASK-129.5 的两份记录。解析诊断与编辑器不互相导入新增实现，编辑器使用基线已有的比较诊断。三项手册的模型和测试彼此独立。按下方脚本实测五项均可单独应用再撤回，也能从开发候选和本次初审候选各自反向撤回再恢复，临时索引的树均返回起点。独立重放得到 `d2804f433e9ce08ecc731f7e259250cd331e7291`。未对每种撤回组合做整仓构建。

### AC 2 通过

- 在五项汇合版本已验证 21 个 CLI 与 Chromium 正反例、谓词编辑与运行、Gate 三步轨迹、两个仓外包管理器宿主及正常取消和求值错误。原专项并行超时及分批复验记录见 TASK-129.2 的 review.md。未见合法语法、生成器、宿主接口或清理时序回退。
- 在父候选重跑开发记录的完整混合错误探针，再用上下文字段在左的 >= 变体独立复验。两轮均在漏逗号时拒绝操作，补逗号后只给一项，应用后无诊断。Live 先保持 Locked、赋值均为零，再进入 Open 并赋值 1、2。各轮 10 个 MCP 调用满足断言，四项 invalid-source 共享诊断且仅回放失败设置 isError，后续 invalid-event、step-limit、assertion-failed、invalid-arguments 与成功恢复符合 docs/MCP.md。
- MCP 和回放专项 4 文件 96/96。DRAFT-34 在负载高时可能让三次 CLI 调用超过 5 秒。保留原时限串行复跑 numeric-live 10/10，相关用例 3025 毫秒。待维护者决定拆分输入或单独设置时间预算。

### 复验及限制

Linux、Node 26.15.0、pnpm 12.29.0。在仓库根用 Bash 运行，先检查开发记录中的脚本。初审的专项结果不能代替整仓门禁。开发整仓测试有 8 项超时，开发记录披露了 117 项复跑通过。协调者另排整仓验证，终审须核对该结果、全部子项及本记录后再核销。未在本轮重复桌面验收或外部发布。

```bash
set -eo pipefail
doc=docs/discussions/handoffs/TASK-129/development.md
git diff --check e67a713..025c99f
git diff --name-only a253edb 025c99f
sed -n '/^python3 - /,/^PY$/p' "$doc" | bash -e
sed -n '/^python3 - /,/^PY$/p' "$doc" | sed 's/("a253edb",/("025c99f",/' | bash -e
sed -n '/^($/,/^)$/p' "$doc" | bash -e
sed -n '/^($/,/^)$/p' "$doc" | sed 's/event.generation == ctx.generation/ctx.generation >= event.generation/g;s/"=="/">="/g' | bash -e
pnpm exec vp test run --maxWorkers 1 packages/statechart-compiler/tests/{mcp-server,mcp-simulation,source-replay,validation-boundaries}.test.ts
VP_RUN_CONCURRENCY_LIMIT=1 VITEST_MAX_WORKERS=1 pnpm exec vp test run packages/statechart-compiler/tests/numeric-live.test.ts --reporter=verbose
```

## 第二轮独立初审 · PASS，交隔离终审

本轮重读父项及 129.1、129.2 的三份交接。首轮初审只比较补丁往返后的树，漏验了撤回后的实际文件与链接，原 AC 1 依据不足。按终审退回记录复验修订 `55510c3`、`0e203ef`、`05e1ca1` 与父项 `1937e89`。后者也是本轮候选。回读三项 CLI 均为 In Progress。

### AC 1 复审通过

在 `68ce554` 用终审脚本抽取 `5712b53` 反例，整项反向应用时父记录无法找到子项开发记录，保留历史时子项记录找不到实现。开发棒二次退回的独立交付反例也已复现。两项修订分别通过版本消费四态与守卫交付四态，见各自第二轮初审。

从 `e67a713` 分别应用各项原提交及其记录修订。在另一组副本中，从 `1937e89` 分别只撤回每项交付内容。两组均在恢复补丁前使用原有 docs-drift 链接检查，独立交付 5/5，保留历史撤回 5/5。逐一比对变更范围为 4、8、2、1、2 个文件，Backlog 和交接未被撤掉。十次恢复均与起始树相同，分别为 `58e2ec0` 和 `0a6e678`。另外逐一 git show 核实父开发表中的原手册标题与行号，五处均可按历史提交查阅。撤回后当前手册章节可能消失，应保留本地提交历史。

### AC 2 复审通过

本轮候选与协调者已验收的 `c53e855` 在 Backlog 和交接以外无差异。重建 7/7，诊断、快速修复、结构、Live 与手册 5 文件 83/83。混合错误探针再次验证无误修、修复后真实转移和 10 条 MCP 结果。沿用双宿主及桌面功能证据。已回读 DRAFT-37，默认守卫的结构提示可能误导宿主要求必选回调，按 contracts.slots.optional 判读的绕法已由开发和终审用 Live 与生成 Actor 验证。改码或澄清提示仍待裁定。首轮负载限制和终审 DRAFT-34、DRAFT-36 的串行复跑记录仍适用。

```bash
set -eo pipefail
doc=docs/discussions/handoffs/TASK-129/development.md
git diff --exit-code c53e855 1937e89 -- . ':(exclude)backlog/**' ':(exclude)docs/discussions/handoffs/**'
export INTEGRATION=1937e89
sed -n '/^python3 <<.CHECK129./,/^CHECK129$/p' "$doc" | bash -e
unset INTEGRATION
pnpm run build:packages
pnpm exec vp test run --maxWorkers 1 packages/statechart-compiler/tests/{diagnostic-codes,lsp/guard-comparison,structure,live-machine}.test.ts tests/docs-drift.test.ts
sed -n '/^($/,/^)$/p' "$doc" | bash -e
```

限制与交回。十个中间态验证资料存在性和 Git 树，未逐一重建整仓。版本流程仅在临时副本执行。终审请以最新未升版候选复跑中间状态检查，核实子项复审记录与协调者整仓门禁后再核销。
