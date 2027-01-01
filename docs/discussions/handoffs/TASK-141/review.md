# TASK-141 初审记录 · AOT 只读漂移检查

## 第 0 轮 · OPEN

独立初审者在基线 `68ce554e87e0c646be98b7ed30b34451e3a58dd8` 开审。已运行 `pnpm --silent dlx backlog.md@1.57.4 task view TASK-141 --plain`，状态为 To Do，三项验收均未勾选。未列前置依赖。目前仅确定复验范围，未收到本任务候选，尚未运行专项测试。

### 独立复验计划

1. **AC1** 核对 `packages/statechart-compiler/src/cli/main.ts`、命令帮助和 `docs/EMIT-PKG.md` 对 generate 与 emit-pkg 的支持范围。逐个检查干净输出、缺文件、改内容、遗留产物和无效模型。记录退出码及输出路径，区分生成失败与漂移，避免不适用的选项悄悄执行普通写入。
2. **AC2** 对不存在的输出目录、空目录、模型改名与删除、LF 和 CRLF 逐一检查。并置手写实现、同后缀无关文件和确定归属的旧产物，追踪 `packages/statechart-compiler/src/cli/write-package.ts` 的归属判定。比较前后目录树、字节和修改时间，结合写操作跟踪排除临时创建再删除。任意写入、误判手写文件或漏报有归属的孤儿均须退回。
3. **AC3** 在仓外独立消费目录调用实际打包的 CLI，使用相同合成输入对比基线与候选普通生成的相对路径和内容。按支持范围依次执行生成、检查、篡改、检查、重新生成、再检查，预期检查依次成功、失败、成功。确认消费过程不依赖仓内 `scripts/check-generated.mjs` 或源码导入。

### 交接与退回

收到候选后先读同目录 `development.md`，记录实际起点和候选 SHA，核对完整差异及调用方。复验从 `pnpm exec vp test run packages/statechart-compiler/tests/emit-pkg.test.ts --maxWorkers=1` 开始，另跑候选新增用例和上述独立场景。任一验收不符、无法定位或无法依交接记录重现时，退回开发棒并记录最小复现。终审须按同一候选核对后续逐项实测，本轮不计通过。
