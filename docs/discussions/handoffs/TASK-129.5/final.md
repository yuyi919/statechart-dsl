# TASK-129.5 终审 · 取消和求值异常时的宿主清理

**第一轮 PASS。允许核销 AC 1、2，无 DoD 条目。** 我在全新隔离工作树中完整对读本项 [development.md](development.md)、[review.md](review.md)，并回读任务为 In Progress。共同基线 `e67a713`，开发 `5036b5f`，初审 `c4f46ef`，初审排版与合并补验 `a7905e9`、`51c6f30`。本轮终审起点及整合候选为 `68ce554e87e0c646be98b7ed30b34451e3a58dd8`。

## 核销证据

- **AC 1**　直接运行 [LIVE-MACHINE 的完整示例](../../../LIVE-MACHINE.md#取消和求值异常时回收宿主资源)。两个独立实例开始时均为 Loading、active，在途调用已取得未中止信号，宿主定时器已启动。正常 CANCEL 后为 Cancelled、done，错误通知 0 次，exit 1 次。CHECK 除零后为 Loading、error，订阅收到与快照相同的 RangeError 1 次，exit 0 次。两次都在 finally 前确认信号已中止且定时器已释放 1 次。额外重复调用 release 后计数仍为 1。
- **AC 2**　出错后补发 CANCEL，状态值、终止状态和错误次数均未改变。让模拟下载忽略信号，两个实例终止后仍各打印一次 `late data`。这验证了手册所述的宿主责任。分别移除错误订阅或退出动作的释放调用，两个负例都在 finally 前触发 `0 !== 1`，因此兜底清理无法掩盖提前释放的缺失。

检查了 `tests/docs-drift.test.ts` 对手册原文的提取及实际输出断言。脚本仅用 Node、XState 及 `@stateclause/compiler` 根入口。`packages/statechart-compiler/src/runtime/machine/live.ts` 的 `createAsyncLogic` 将 signal 作为最后一个实参，示例无业务参数，直接收到信号。本轮含 TASK-132 的准入检查和 TASK-130 的回放预算改动，实测不要求额外宿主参数，规则比较、裸名调用及异常传播仍符合手册。

## 复验与限制

Linux、Node 26.15.0、pnpm 12.29.0、编译器 0.3.0、XState 6.0.0-beta.14。仓库根运行。构建 7/7，定向检查通过。与 TASK-129.4 联测 4 文件 48/48，包含上轮并发门禁超时的 Live 与 AOT 差分用例，未改时限。这里仅验证本地 Node 计时器、普通 Live Actor 和主动忽略信号的模拟工作，未接入真实下载、Effect 或浏览器生命周期。

````bash
pnpm run build:packages
pnpm exec vp check docs/EMIT-PKG.md packages/statechart-compiler/tests/emit-pkg.test.ts tests/docs-drift.test.ts docs/LIVE-MACHINE.md
pnpm exec vp test run --maxWorkers 1 packages/statechart-compiler/tests/{emit-pkg,live-machine,live-machine-differential}.test.ts tests/docs-drift.test.ts
set -eo pipefail
example=$(awk '/^```js$/{p=1;next} p && /^```$/{exit} p' docs/LIVE-MACHINE.md)
test -n "$example"
(
cd packages/statechart-compiler
printf '%s\n' "$example" | node --input-type=module
for fault in '/errors.push(error)/{n;d;}' '/exits++/{n;d;}'; do
if result=$(printf '%s\n' "$example" | sed "$fault" | node --input-type=module 2>&1); then exit 1; fi
printf '%s\n' "$result" | head -12
grep -q '0 !== 1' <<< "$result"
done
printf '%s\n' "$example" | sed 's/return delay(60000, "data", { signal })/return delay(50, "data").then(x => {assert(signal.aborted); console.log("late", x); return x})/' |node --input-type=module
printf '%s\n' "$example" | sed 's/    actor.stop()/    release(); release(); actor.stop(); release()/' |node --input-type=module
)
````

前两次删除仅对送入 Node 的字符串生效，未编辑手册。复验时应看到两个预期的失败断言，忽略信号的变体及重复释放变体均应成功。
