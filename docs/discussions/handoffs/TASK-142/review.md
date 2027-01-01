# TASK-142 初审记录 · 工作区宿主契约诊断

## 第 0 轮 · OPEN

独立初审者在基线 `68ce554e87e0c646be98b7ed30b34451e3a58dd8` 开审。已运行 `pnpm --silent dlx backlog.md@1.57.4 task view TASK-142 --plain`，状态为 To Do，三项验收均未勾选。前置 TASK-132 仍为 In Progress，复验时须确认候选包含相应宿主契约。目前仅确定复验范围，未收到本任务候选，尚未运行专项测试。

### 独立复验计划

1. **AC1** 按 `docs/VSCODE.md` 给两个根目录的同名文件配置相反约束，另设未匹配文件。检查禁用时仍报语言错误，启用时只对目标发布契约诊断。送入错误字段、无效配置和含执行标记的脚本内容，观察配置错误位置并确认标记未执行。
2. **AC2** 经 LSP 打开、未保存修改、撤销，再更新和移除契约、切换工作区。逐次记录文档 URI、版本及诊断集合。对比磁盘旧内容与编辑缓冲区，观察错误消失时是否清空，特别检查相近路径前缀的工作区是否串用规则。
3. **AC3** 对同一源码与契约分别走 `packages/statechart-compiler/src/language/workspace` 和 `packages/statechart-compiler/src/runtime/contracts/host.ts` 对应入口。用等价类型、签名不符和含多字节字符的源码比对错误码和起止范围。交错旧版重建与新版修改或取消，确认最终诊断属于最新输入。跨根泄漏、旧结果回写、重复实现导致判定分歧均须退回。

### 交接与退回

收到候选后先读同目录 `development.md`，记录实际起点和候选 SHA，核对完整差异及调用方。复验从 `pnpm exec vp test run packages/statechart-compiler/tests/lsp --maxWorkers=1` 开始，另跑候选新增用例和上述独立场景。任一验收不符、无法定位或无法依交接记录重现时，退回开发棒并记录最小复现。终审须按同一候选核对后续逐项实测，本轮不计通过。
