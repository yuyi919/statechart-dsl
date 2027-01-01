# TASK-141 初审记录 · AOT 只读漂移检查

## 第 0 轮 · OPEN

独立初审者在基线 `68ce554e87e0c646be98b7ed30b34451e3a58dd8` 开审。已运行 `pnpm --silent dlx backlog.md@1.57.4 task view TASK-141 --plain`，状态为 To Do，三项验收均未勾选。未列前置依赖。目前仅确定复验范围，未收到本任务候选，尚未运行专项测试。

### 独立复验计划

1. **AC1** 核对 `packages/statechart-compiler/src/cli/main.ts`、命令帮助和 `docs/EMIT-PKG.md` 对 generate 与 emit-pkg 的支持范围。逐个检查干净输出、缺文件、改内容、遗留产物和无效模型。记录退出码及输出路径，区分生成失败与漂移，避免不适用的选项悄悄执行普通写入。
2. **AC2** 对不存在的输出目录、空目录、模型改名与删除、LF 和 CRLF 逐一检查。并置手写实现、同后缀无关文件和确定归属的旧产物，追踪 `packages/statechart-compiler/src/cli/write-package.ts` 的归属判定。比较前后目录树、字节和修改时间，结合写操作跟踪排除临时创建再删除。任意写入、误判手写文件或漏报有归属的孤儿均须退回。
3. **AC3** 在仓外独立消费目录调用实际打包的 CLI，使用相同合成输入对比基线与候选普通生成的相对路径和内容。按支持范围依次执行生成、检查、篡改、检查、重新生成、再检查，预期检查依次成功、失败、成功。确认消费过程不依赖仓内 `scripts/check-generated.mjs` 或源码导入。

### 交接与退回

收到候选后先读同目录 `development.md`，记录实际起点和候选 SHA，核对完整差异及调用方。复验从 `pnpm exec vp test run packages/statechart-compiler/tests/emit-pkg.test.ts --maxWorkers=1` 开始，另跑候选新增用例和上述独立场景。任一验收不符、无法定位或无法依交接记录重现时，退回开发棒并记录最小复现。终审须按同一候选核对后续逐项实测，本轮不计通过。

## 第 1 轮 · 独立初审 PASS

已读同目录 `development.md` 全文，CLI 回读 TASK-141（In Progress，三项未勾选）及 DRAFT-39（Draft）。基线 `9c05682e0cb5ffcab4cbf726c8056ffacacbff56`，交接 `9ddbedfaf50f01972e48f7df64981cbfd7a75ed4`，集成候选 `ec49b9c1956843b6f6317356a98e5af4e778fcac`。已核对开发及合并差异，交接到候选的 CLI 源码无变化。

集成树执行下述编译器构建命令为 3/4，仍受 [TASK-142](../TASK-142/review.md) 的 LSP 缺失导出阻塞。故独立导出本项交接与基线验证。以下 3/3 只针对 TASK-141。请终审在不含该阻塞或已修复的树中复验制品。

### 复现与验收

仓库根用 Bash 执行，避免把副本放在被忽略的目录。首次使用被忽略目录时格式化未找到目标，换普通目录后两版编译器构建均 4/4。

```bash
set -euo pipefail
work=$(mktemp -d "$PWD/review141-XXXXXX")
for rev in 9c05682 9ddbedf; do
  mkdir "$work/$rev"
  git archive "$rev" | tar -x -C "$work/$rev"
  (
    cd "$work/$rev"
    pnpm install --offline --frozen-lockfile
    pnpm exec vp run --concurrency-limit 1 '@stateclause/compiler#build:unit'
  )
done
cd "$work/9ddbedf"
pnpm exec vp test run --maxWorkers=1 packages/statechart-compiler/tests/{generate-target,generate-directory,generate-names,emit-pkg,child-generation,cli/check-generated}.test.ts
stage="$work"
mv "$work/9c05682" "$stage/base"
mkdir -p "$stage/client/models"
```

专项 6 文件 42/42，含新增 8 项。继续执行开发记录“独立消费与基线对照”中从 `pnpm --dir packages/statechart-compiler pack` 开始的部分，独立项目用复制模式安装本地 tarball。两种命令名的帮助均列出检查选项。

1. **AC1 通过。** `packages/statechart-compiler/src/cli/main.ts` 收齐检查结果后才输出。干净退出 0，缺失、修改、孤儿退出 2 并列绝对路径，校验或生成失败、冲突、链接目录退出 1。生成失败不输出局部漂移。范围与 `docs/EMIT-PKG.md` 一致。
2. **AC2 通过。** 用 Node 权限禁止写入，覆盖空目录、改名、删光模型、CRLF 和非法字节。目录按文件头识别机器孤儿，单文件不推断其他机器归属，旧图不推断归属。实现骨架只检查存在。切换 Effect 至纯包时 `write-package.ts` 按固定路径、完整清单和摘要判断，手改旧源码为 modified，损坏清单不推断孤儿。下方补测移动机器文件后仅报一缺失一孤儿，手写同后缀文件未误报，大小和修改时间保持一致。
3. **AC3 通过。** 基线与交接版普通生成的单机 6、纯包 5、Effect 包 8 文件逐字节一致。改 Lamp 初态后三组分别报 2、2、3 条修改，均退出 2。重生成后全部 0，手写实现及附加文件保留。两包各自类型检查与打包后，三组复检仍为 0。

### DRAFT-39 和补充反例

在消费项目 client 目录另行执行。普通生成同名文件仍会覆盖第一台，实测只剩 implementFoo_Bar。检查拒绝冲突，退出 1。将第二个名字改为 FooPanel 后得到两个文件，复检 0。宿主引用须同步修改。存量问题已登记，待裁定普通写入前拒绝整批或提供显式命名。无新增草稿。

```bash
set -eu
cli=node_modules/@stateclause/compiler/dist/cli/main.mjs
mkdir check-again
echo 'machine FooBar {} machine Foo_Bar {}' > check-again/name.sc
node "$cli" generate check-again -d old
grep 'function implementFoo_Bar' old/foo-bar.machine.ts
check_cli() {
  local rc=0
  node --permission '--allow-fs-read=*' "$cli" generate check-again -d old --check || rc=$?
  test "$rc" -eq "$1"
}
check_cli 1
echo 'machine FooBar {} machine FooPanel {}' > check-again/name.sc
node "$cli" generate check-again -d old
check_cli 0
mv old/foo-panel.machine.ts old/other.machine.ts
echo '// user' > old/local.machine.ts
before=$(stat -c '%n %s %y' old old/*)
check_cli 2
test "$before" = "$(stat -c '%n %s %y' old old/*)"
```

本项交隔离终审。整仓门禁和合并后制品复验留待后续阶段。
