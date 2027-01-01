# TASK-129.5 独立审查 · 宿主资源回收

OPEN · 基线 `e67a713`。仅记录审查计划，尚未接收候选提交。

## 验收与反例

按 LIVE-MACHINE 用公开 API 分别运行取消与求值异常，记录状态值和运行状态、错误订阅、exit、在途 invoke 的 AbortSignal 与实际释放次数。

先确认工作已启动，再触发异常并追加 CANCEL。让一项工作忽略 signal，重复触发清理检查幂等性，区分独立动作资源与子 Actor。

## 判退与交接

只凭状态名判活、把信号视为资源已释放、漏测终止后事件、重复释放或依赖内部接口时退回。

收到通知后先读同目录 `development.md`，再独立核查提交差异、调用方与实测。若交接不足以定位改动或复现验收，退回开发补证。每轮记录候选版本、命令、结果、风险、判定和下一棒要求。

## 第一轮初审 · PASS

独立初审者先读同目录 `development.md`，核对基线 `e67a713` 至候选 `5cf2494` 中的 `5036b5f`。检查手册、任务记录及 `tests/docs-drift.test.ts` 新用例。沿 `packages/statechart-compiler/src/runtime/machine/live.ts` 核实 `loadLiveMachine` 在构造异步逻辑时把 signal 追加到调用实参末尾。示例的无参调用直接接收它，使用编译器公开出口。

- **AC 1 通过**。Linux、Node 26.15.0、pnpm 12.29.0，安装及构建后运行下列命令。原文依次输出 `Cancelled done`、`Loading error`。两个实例启动时均有活动计时器和未中止信号。取消与异常的错误通知分别 0、1 次，退出分别 1、0 次。两者信号均中止，收尾前后释放计数均为 1。移除错误订阅的释放动作后，正常取消通过，异常路径在 finally 前报 `0 !== 1`，退出码 1。
- **AC 2 通过**。异常快照保留 Loading 和同一个 RangeError，补发 CANCEL 后状态与错误计数不变。第三次验证让任务忽略信号，在两条路径均已终止后仍观察到两次 `late data`，印证宿主需自行清理。没有改动文件。

````bash
pnpm exec vp test run tests/docs-drift.test.ts packages/statechart-compiler/tests/{emit-pkg,live-machine,live-machine-differential}.test.ts
example=$(awk '/^```js$/{p=1;next} p && /^```$/{exit} p' docs/LIVE-MACHINE.md)
cd packages/statechart-compiler
echo "$example" | node --input-type=module
echo "$example" | sed '/errors.push(error)/{n;d;}' | node --input-type=module
echo "$example" | sed 's/return delay(60000, "data", { signal })/return delay(50, "data").then(x => {assert(signal.aborted); console.log("late", x); return x})/' | node --input-type=module
````

以上列出与实测内存替换等价的 Bash 复现步骤。与 129.4 联测共 4 文件 48/48，定向 vp check 通过。无阻塞。未涉及真实网络、浏览器或 Effect。请终审确认断言早于收尾，第二次 Node 运行应失败，第三次应成功。

## 五项合并补验 · PASS

独立初审在 `0d3b48b` 重跑上轮第一条 Node 示例，重新构建的编译器仍接受无参声明和调用，先后得到 `Cancelled done`、`Loading error`，两条路径的释放和订阅断言全部通过。规则中的比较没有被识别成守卫错误。范围同第一轮，终审可按原命令复核。
