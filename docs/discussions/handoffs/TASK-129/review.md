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
