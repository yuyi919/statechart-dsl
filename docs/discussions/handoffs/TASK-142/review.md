# TASK-142 初审记录 · 工作区宿主契约诊断

## 第 0 轮 · OPEN

独立初审者在基线 `68ce554e87e0c646be98b7ed30b34451e3a58dd8` 开审。已运行 `pnpm --silent dlx backlog.md@1.57.4 task view TASK-142 --plain`，状态为 To Do，三项验收均未勾选。前置 TASK-132 仍为 In Progress，复验时须确认候选包含相应宿主契约。目前仅确定复验范围，未收到本任务候选，尚未运行专项测试。

### 独立复验计划

1. **AC1** 按 `docs/VSCODE.md` 给两个根目录的同名文件配置相反约束，另设未匹配文件。检查禁用时仍报语言错误，启用时只对目标发布契约诊断。送入错误字段、无效配置和含执行标记的脚本内容，观察配置错误位置并确认标记未执行。
2. **AC2** 经 LSP 打开、未保存修改、撤销，再更新和移除契约、切换工作区。逐次记录文档 URI、版本及诊断集合。对比磁盘旧内容与编辑缓冲区，观察错误消失时是否清空，特别检查相近路径前缀的工作区是否串用规则。
3. **AC3** 对同一源码与契约分别走 `packages/statechart-compiler/src/language/workspace` 和 `packages/statechart-compiler/src/runtime/contracts/host.ts` 对应入口。用等价类型、签名不符和含多字节字符的源码比对错误码和起止范围。交错旧版重建与新版修改或取消，确认最终诊断属于最新输入。跨根泄漏、旧结果回写、重复实现导致判定分歧均须退回。

### 交接与退回

收到候选后先读同目录 `development.md`，记录实际起点和候选 SHA，核对完整差异及调用方。复验从 `pnpm exec vp test run packages/statechart-compiler/tests/lsp --maxWorkers=1` 开始，另跑候选新增用例和上述独立场景。任一验收不符、无法定位或无法依交接记录重现时，退回开发棒并记录最小复现。终审须按同一候选核对后续逐项实测，本轮不计通过。

## 第 1 轮 · RETURN 给 TASK-142 开发棒

已读同目录 `development.md` 全文并通过 Backlog CLI 回读，本项 In Progress，三项未勾选，前置 TASK-132 已完成。审查开发基线 `ea18558eea8e026d86d847d4783fc404d7d0e38a` 到交接 `dbdc11c` 的差异，再检查与 TASK-134 组合后的候选 `ec18bc77362b6ca4d280ab8a93a870f09d730bbc`。开发记录反映独立分支的结果，合并后无法构建语言服务器。初审 0/3，须在组合基线上补正。

### 两项阻塞

1. `packages/statechart-compiler/src/lsp/host-contracts.ts:6` 从 `runtime/agent-tools.js` 导入的 `validateStatechartSource` 已由 TASK-134 移至 `runtime/machine/replay/admission.ts`。该入口经 `language/main.ts` 无条件装配，即使未启用配置也无法生成 LSP 制品。请复用现有校验流程，核对静态检查范围及分层，不要恢复一套重复的错误码或类型比较。
2. `packages/statechart-compiler/src/runtime/contracts/data.ts:95` 的穷举校验仍使用完整 `keyof HostContract`，遗漏 TASK-134 新增的 `scenarios`。配置读取器会把合法场景字段报告为未知，`apps/vscode/package.json` 却说明与 validate 采用相同的 HostContract。任务只要求静态一致性，建议显式界定静态子集、说明场景留给运行时并测试配置诊断，避免仅靠移除类型检查通过。同步清单、`docs/VSCODE.md` 和交接记录，明确含该字段时的行为。

### 独立复现与逐项结论

在组合候选根目录逐条执行。

```sh
export VP_RUN_CONCURRENCY_LIMIT=1 VITEST_MAX_WORKERS=1
pnpm exec tsc -p packages/statechart-compiler --noEmit
pnpm run build:packages
test -f packages/statechart-compiler/dist/language/main.mjs
pnpm exec vp test run --maxWorkers=1 packages/statechart-compiler/tests/lsp/host-configuration.test.ts packages/statechart-compiler/tests/runtime/host-{scenarios,admission}.test.ts
pnpm exec vp run audit:boundaries
git diff --check ea18558 HEAD
```

类型检查退出 2，依次为 TS2724 缺导出、两处 TS7006 和 TS2741 缺 scenarios。构建 6/7，Missing export，退出 1。入口文件不存在。独立源码测试 3 文件 45/45，边界检查 347 文件、0 新增、21 存量、0 过期，差异检查通过。以下只在当前 Node 进程将包内源码相对导入指向 TypeScript，直接检查选择器，未修改源码或替换校验逻辑。

```sh
cd packages/statechart-compiler
node --input-type=module <<'JS'
import { registerHooks } from 'node:module'
registerHooks({resolve(s,c,next){if(s.startsWith('.')&&s.endsWith('.js')&&c.parentURL?.includes('/statechart-compiler/src/'))return next(s.slice(0,-3)+'.ts',c); return next(s,c)}})
const { readFolderContracts }=await import('./src/lsp/configuration.ts')
console.log(readFolderContracts([{file:'a.sc',contract:{scenarios:[{steps:[]}]}},{file:'b.sc',contract:{initial:'A'}}]).files)
JS
```

- **AC1 未通过。** 配置专项 29 例通过，另测同根两条配置，a.sc 返回 `Unknown field statechart.hostContracts[0].contract.scenarios.`，b.sc 保留 initial。还需澄清上述契约范围并恢复有配置和无配置客户端的实际启动。
- **AC2 未能复验。** 已核对连接内缓存、版本和任务标记，以及协议测试的嵌套根移除、关闭重开、延迟响应和撤销。因本次构建缺少入口，未运行 stdio 或桌面会话，无法确认最终发布结果。
- **AC3 未通过。** 进程内场景与联合专项 16 例通过。LSP 调用链断开，无法对照同源码的错误码、UTF-16 范围、联合等价或并发更新。开发基线的 8/8 不能作为当前候选结果。

请开发棒保留第一轮记录并追加组合修复及实测，运行上述检查、完整 LSP 专项、VSIX 构建和制品协议测试。复审先确认同一候选能构建，再用双根分别发送静态契约和含 scenarios 的配置，交错未保存编辑、旧配置迟到和撤销，核对根间隔离及最新诊断。两项问题均在本次验收范围，不另拆草稿。
