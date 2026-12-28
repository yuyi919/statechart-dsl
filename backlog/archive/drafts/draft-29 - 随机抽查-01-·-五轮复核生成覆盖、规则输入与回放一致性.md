---
id: DRAFT-29
title: 随机抽查 01 · 五轮复核生成覆盖、规则输入与回放一致性
status: Draft
assignee: []
created_date: '2026-12-26T20:39:33Z'
updated_date: '2026-12-28T11:32:01Z'
labels:
  - review
  - random-audit
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
## 维护者裁定与排期（2026-12-26）

七项复现证据保留在本草稿。下文高、中、低表示抽查时的影响评估。三项独立修复按下表排序，进展见对应任务。

| 项目 | 任务 | 范围 |
| --- | --- | --- |
| 2 · 高 | TASK-96 | 已完成。按 ADR 0020，经 `facts` 转取后确定未声明的字段在首个错误段报 `unknown-fact-field`。DRAFT-12 其余条目另议。 |
| 4 · 中 | TASK-97 | 已完成。Web 调规演示区分安装和求值结果，避免旧轨迹被当作新结果。 |
| 5 · 低 | TASK-98 | 已完成。固定七人版事件库整批拒绝稀疏输入。配置版 `powers` 仍由 DRAFT-27 单独跟踪。 |

其余四项保留为已知问题，本轮不建修复任务。

- **3a · 生成覆盖**。常规命名较少出现此类碰撞。遇到同名输出时改名即可，也可使用 `emit-pkg`。不调整文件名或生成流程。
- **3b · MCP 输入**。当前优先使用 CLI，MCP 调用显式传 `context`。等集中开发 MCP 时再统一输入校验。
- **1a、1b · Reasoner**。仅保留事实变量捕获和非有限数证明经 JSON 丢值的记录。暂用无自由变量的事实，序列化前限制为有限数。

## 范围与结论

在 `master` 的 `9c0ab0f` 抽查，另用合并前的 `3ebb773` 通过 `git archive` 导出、按锁文件独立重建。以下 7 项在两个版本上都能复现，不能归因于本次合并。

从 `git ls-tree -r --name-only 9c0ab0f` 取手写 `.ts`，排除 `generated/`、`index.ts`、`*.d.ts` 和两个生成示例包。按下列五组各自排序，用同一个 Python `random.Random(int("9c0ab0f", 16))` 依次 `sample(pool, 2)`，再沿调用链检查。10 个入口中 9 个在此次合并未变。以下编译器路径相对 `packages/statechart-compiler/src/`。

## 1 · 推理器（5 选 2）

入口为 `packages/reasoner/src/term.ts`、`evidence.ts`。

**1a · 中 · 含变量的事实会捕获查询中的同名变量。** `engine.ts:308–318,434–449` 对事实直接合一，规则调用才经 `term.ts:127–166` 换名。

- 向空引擎的 `facts.assert` 传入 `pred("edge", v("x"), atom("b"))`。查 `edge(a, ?x)` 返回空集，只将查询变量改成 `?y` 就返回 `b`，两次都已穷尽。改由空前提规则生成 `edge(X,b)`，再用 `target(T) ← edge(a,T)`，当 T 分别命名为 x、y 时两轮 `deriveOnce()` 的新增数为 `[1,0]`、`[1,1]`，后向查询仍可从原规则推出 b。
- 暂将写入及物化结果限于无自由变量的事实。写入具体 `edge(a,b)` 后两次查询都返回 b，两种命名的规则都能物化。待结合 DRAFT-3 选定只接收具体事实，或每次匹配都独立换名。仅修改用户变量名不能根治。

**1b · 低 · 独立推理器的数值证明经 JSON 丢值。** `term.ts:39–41,54–57` 接受非有限数，`engine.ts:51–57` 的证明可交给 JSON。用 `score(num(x))` 断言并查询时，`NaN` 和正负无穷的证明经过 JSON 往返都变成 `{kind:"number",value:null}`。宿主在写入前用 `Number.isFinite` 能拒绝三者，0、-0 和 2.5 的证明往返一致。DSL 的 `runtime/reasoner-facts.ts:16` 已限制有限数。待决定记录 JSON 适用范围或提供无损编码，保留内存中的 SameValueZero。

对照 DRAFT-6，零前提公理物化前后基础证据和未解析集均空。撤回真实支持后，`unresolvedIds` 正确包含原 ID。没有发现这两种情况混淆，按 ID 查询的性能问题仍独立。

## 2 · 编译器 language、ir、runtime、v6（70 选 2）

入口为 `language/value-scope.ts` 和 `v6/requirements.ts`。

**2 · 高 · 经过事实别名后，拼错字段可以静默走错分支。** `language/value-scope.ts:141–158` 选择规则路径模式，`language/value-types.ts:305–317` 在无候选字段时退为 `any`。本例没有多事件缺字段或可选值。

```sc
type Row = { price: number }
machine Basket {
  input { row: Row }
  context { row: Row = input.row }
  facts { copy = ctx.row full = facts.copy.prcie > 0 }
  ruleset accept -> boolean { facts.full => true | _ => false }
  initial Done
  final Done
}
```

- 用 `{"context":{"row":{"price":10}},"event":{}}` 求值。直接读 `ctx.row.prcie` 会报未知字段。经 `facts.copy` 后 CLI 校验零诊断、双入口严格编译通过，CLI、浏览器、Pure、Effect 和 `./rules` 都走 `accept#1`，结果为 false。换成 `facts.copy.price` 后都命中 `accept#0`。
- 暂在声明处核对字段，关键路径对实际 `ruleId` 做断言。宿主多传 `prcie: 9` 时错误路径也会返回 true。建议结合 DRAFT-12 先对已知记录所有成员均未声明的字段给精准诊断，裁定 Warning 或 Error。保留开放输入、可选键、联合中部分成员缺键和惰性必填检查的边界。
- 七人版对照（TASK-96）。将 `types.sc` 和 `day-phase.sc` 复制到同一临时目录。全员存活，1 号已投 2 号，票箱中仅 2 号有 1 票。再次让 1 号投 2 号，原模型命中 `ballot#0` 并返回 Invalid。只把 `duplicate` 中的 `facts.voted.s1` 改为 `facts.voted.s8`，CLI 仍零诊断，`eval -r ballot` 却命中 `ballot#4` 并返回 Vote，总票数升到 2。改为 `ctx.box.voted.s8` 则报未知字段。`Voted.Seats` 是单变体 ADT，此处仅用临时副本模拟拼写错误，仓内示例的查重正常。

对照 ADR 0006，叶机包含一次 Actor 调用的链，正反声明顺序下 Effect 均接受 10 条调用边并拒绝 11 条，Pure 两者都能生成。

## 3 · CLI 与 MCP（8 选 2）

**3a · 高 · 单机生成文件互相覆盖。** `cli/generator.ts:20–43,46–60,118–123`、`cli/main.ts:89–106`。

- 在空目录放两台独立机器 `machine FooBar { initial First final First }` 和 `machine Foo_Bar { initial Second final Second }`。两者都映射成 `foo-bar`。普通 `generate` 退出 0、标准错误为空，只剩一个机器文件。加 `--impl --mermaid` 时报告 5 次写入，实际 3 个文件。骨架引用第一台工厂，机器和图属于后一台，严格 TS 报 TS2724。调换顺序后幸存者互换，分成同目录两份文件依然复现。既有手写骨架本身受保护。
- 改后者为 `FooOther` 得到 6 个文件，或保留两名用 `emit-pkg` 导出两工厂，两者均通过严格编译。改名时应核对规范化后的文件名。此问题与 DRAFT-28 的排版治理分开。

**3b · 高 · MCP 忽略错误输入键，给出看似成功的结论。** `mcp/server.ts:85–92,164–180` 与 `cli/cli-util.ts:86–93`。

- 用 `machine Price { context { n: number = 0 } ruleset ok -> boolean { ctx.n > 0 => true | _ => false } }`，输入 `{"ctx":{"n":3}}`。CLI `eval` 退出 1 并提示用 context。真实 stdio `eval_sc_ruleset` 把该对象当空输入，返回 `ok: true` 和 false（`ok#1`）。额外的 `extra` 键也只有 CLI 拒绝。
- 显式传 `{"context":{"n":3}}` 两端均命中 `ok#0`，空对象仍可用，两端均拒绝 `context: []`。后续集中开发 MCP 时再核对输入解析、工具 schema 和纠错提示，区分未知顶层键与 context / event 内的业务字段。

## 4 · Web（8 选 2）

**4 · 中 · 动态求值失败后界面把新版本和旧轨迹放在一起。** `apps/web/src/emotion-playground.ts:448–451,535–558,581–602`。Chromium 156 实测生产构建。

- 打开 `#emotion`，等待默认信任值 25 的 v1 结果。在 `facts` 添加 `scale = 80 / ctx.trust`，把信任改成 0 后点“校验并热替换”。界面显示 v2 已生效，求值抛出未捕获的除零错误。上下文仍显示 25，轨迹完整保留 v1，再点评估仍抛错。
- 输入 20 重试得到 4，或在 0 时回滚到 v1 都能恢复。字面量 `80 / 0` 会在安装前拒绝。建议区分版本安装和求值成功，失败时显示位置，清空旧结果或标明旧版本与输入。是否保留 v2 供换输入重试待定，保持 ADR 0014 数值契约。

对照 `apps/web/src/checkout.ts`，100 直接扣款，100.01 先审核。切换备用得到备用收据，重启订单和拒绝路径均通过。

## 5 · 手写示例包（10 选 2）

**5 · 低 · 直接调用固定七人版事件库时，稀疏批次可破坏回放。** `examples/packages/werewolf/src/store.ts:17–27` 的 `map` 跳过空槽，追加时变成 `undefined`。

- 取 Pure / Effect 相同的两条开局事实，提交到独立 EventStore 后再提交 `new Array<Emission>(1)`。严格 TS 接受，返回 Accepted，head 从 2 变 3。第 3 条为 undefined，公屏、玩家和法官投影均抛 TypeError，截到 2 仍正常。正常 `withGame` 未复现，影响限于直接调用者。
- 暂用 `Array.from(batch)` 取快照，含空项时整批拒绝。全空和部分空槽均不再推进 head。与 DRAFT-27 的空槽成因相似，两处宿主入口不同。

对照 `examples/packages/patrol-bot/src/replay.ts` 的 7 条路线、34 个观测点，Pure、Effect 与浏览器规则轨迹对照通过，复测、反序首次命中及取消后的迟到结果符合预期。

复验环境为 Linux x64、Node 26.15.0、pnpm 12.29.0、TypeScript 7.1.2。`9c0ab0f` 上 14 份相关测试文件的 120 例、全量 `pnpm run verify` 的 1,211 例和 `node scripts/check-generated.mjs` 均通过。上述独立复现使用临时目录及合成数据，没有更改测试或示例。
<!-- SECTION:DESCRIPTION:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
本轮排期的 TASK-96、TASK-97、TASK-98 均已完成。推理器 1a、1b 的复现和绕法已转存 DRAFT-6。3a 同名生成覆盖与 3b MCP 输入仍是已知问题，分别用改名或 `emit-pkg`、显式传 `context` 或改用 CLI 绕开。配置版发牌由 DRAFT-27 独立跟踪。
<!-- SECTION:FINAL_SUMMARY:END -->
