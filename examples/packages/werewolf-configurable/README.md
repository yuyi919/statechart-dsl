# 用同一份模型开不同的狼人杀板子

[Table](../../models/werewolf-configurable/table.sc) 负责阶段、权限、枪权与胜负。TypeScript 按局维护动态席位和聚合。保留[固定七人版](../werewolf/README.md)供需要纯模型裁决、五机编排或跨文件导航的读者对照。

在仓库根运行 `pnpm run example:werewolf-configurable`。默认九人，首夜刀 6 号，白天放逐 1 号，次夜猎人开枪，好人获胜。脚本分别执行 Pure 和 Effect，两份事实相同才打印公屏。构建一次即可在本地法官控制台换人数或截断回放。

```sh
node examples/packages/werewolf-configurable/demo.mjs --size 12
node examples/packages/werewolf-configurable/demo.mjs --size 7 --seq 4 --seat 3
node examples/packages/werewolf-configurable/demo.mjs --seq 6 --judge
```

## 配置阵营与能力

演示脚本保留固定的故事，需要至少七席。实际入口 `withGame("pure" | "effect", players, async game => …)` 只要求正安全整数座号不重复，狼、神、民各至少一人。座位可跳号，职业名供本人显示。下面四席无人持有药剂，查验后直接结算夜晚。两名猎人可以先后开枪。

```ts
const players = [
  { seat: 2, faction: "wolf", role: "头狼", powers: [] },
  { seat: 4, faction: "god", role: "巡林者", powers: ["inspect", "shoot"] },
  { seat: 7, faction: "god", role: "猎人", powers: ["shoot"] },
  { seat: 42, faction: "villager", role: "村民", powers: [] },
] satisfies Player[]
```

- 入夜由最小存活狼号 `KILL` 一名非狼。持有 `inspect` 的玩家按座号依次 `INSPECT` 其他活人，然后持有 `brew` 的玩家按座号各选 `SAVE`、`POISON` 或 `SKIP`。可缺席、多人持有或组合技能。每人整局各一剂解药和毒药，不能自救、自毒或重复救同一刀。以入夜名单行动，天亮才公布去重并排序的死讯。
- 被刀、放逐或被枪击且有 `shoot` 的玩家可 `FIRE` 一名活人或 `HOLSTER`。中毒优先取消枪权。枪击可以触发下一名猎人。全部结算后狼灭好人胜，神或民灭狼人胜，同时满足则平局。
- 每天从最小存活座号起轮麦，允许 `SPEAK`、`PASS` 或法官超时。发言去掉首尾空白后须有 1～280 个 UTF-16 码元。每名活人 `VOTE` 一次，可弃票，不能自投或投死人。平票和全弃票均无人出局。放逐引发的枪击结束后进入次夜。

可自由组合上述能力。新增守卫职业、改变技能顺序或引入新胜负条件时，需要显式扩展裁决协议和规则。

## 写侧与回放

- [法官入口](src/index.ts)接收可信身份填入的 `game.submit({ type: "KILL", day: 1, by: 2, target: 4 })`，时钟独占 `game.timeout(day, by)`。只接受玩家命令的标量字段。串行处理期间由法官填入下一位、刀口、查验结果和候选计票，屏蔽玩家伪造的时钟、`DEAL`、`DAWN` 和 `REPORT`。
- [席位索引](src/board.ts)只按已接受事实更新。用 `Map` 和 `Set` 保存有序存活者、已耗药剂、投票者与票数。预览和提交共用常数次查表更新峰值、领先者与并列标记。下一席与阵营人数通过遍历存活者取得。五个同步守卫只查存活、头狼、阵营和两种库存。
- `DawnRequested`、`CensusRequested` 是暂态回执。法官在同一命令内根据本批事实计算刀毒名单和存活摘要，回传给 `Table`，由 `verdict` 决定枪权、终局或下一阶段。整批处理完成才一次追加，`CommandRejected` 不占序号。遇到异常即关闭会话。
- [读侧](src/views.ts)只消费 `game.at(seq)` 的事实副本。`0` 是空历史，省略序号取全部。`publicView` 在放逐结算才公开选票。`playerView(seat, log)` 按本人的阵营和技能叠加队友、生前刀口、个人查验、库存及枪权。`judgeAuditView` 重算每次结算的摘要与 `evalRule_verdictWithTrace`，可查看 `matchedArms` 和 `ruleId`。日志、全局序号和上帝视角只供法官，外部客户端仅取已授权投影。示例不含网络鉴权、持久化或写侧恢复。

## 对照实测

拒绝过期或已死亡的发言者原需六条转移。仅混合宿主和规则守卫可写三条，仅共享事件可写两条，两者结合只需一条。[四组对照](../../../packages/statechart-compiler/tests/guard-matrix.test.ts)检查短路次数和实际触发器。当前模型用 `stale(event.day, ctx.day) or not guard alive(event.by)` 拒绝过期或死亡席位，过期时不查询存活名单。保留 `verdict` 的规则证据。成功时仍区分文本、过麦和超时。投票先用 `toBe(event.tally.duplicate, true)` 检查宿主的计票结果，重复票跳过目标检查。

TASK-86 对照 `6a7dc9d` 的固定版与 `4065bc0` 的配置版，按 `models/<示例>/*.sc` 和 `packages/<示例>/src/*.ts` 的物理行计，含类型、空行和注释，排除生成物、命令行演示与测试。固定版含五机 573 行和类型 43 行。

| 版本     | 模型 | TS 宿主与读侧 | 合计 |
| -------- | ---: | ------------: | ---: |
| 固定七席 |  616 |           482 | 1098 |
| 按局配置 |  176 |           571 |  747 |

两版的审计范围不同。固定版还能回溯各裁决子机，配置版保留领域事实、人数摘要和最终裁决证据。模型省下的 440 行有一部分转移到宿主，手写总量减少约 32%。跨边界的主要成本是区分玩家命令、内部汇总和可入账事实。

从仓库根先运行 `pnpm run verify` 构建两版。下列脚本分别复核双入口、逐前缀隔离和固定发牌下的首夜组合。

```sh
node --disallow-code-generation-from-strings --test examples/packages/werewolf-configurable/test/day.test.mjs examples/packages/werewolf-configurable/test/game.test.mjs
node --disallow-code-generation-from-strings scripts/compare-werewolf.mjs --all-nights
```

[对照脚本](../../../scripts/compare-werewolf.mjs)在两版各自的 Pure 和 Effect 入口执行相同指令。三组主场景进入常规验证。`--all-nights` 另跑全部 234 种合法首夜组合，共 237 个场景、732 步。按命令结束时比较回执、公屏、七份私有视图和结果，将固定席位映射到已知身份字段。两版内部事实粒度不同，每版的逐序号隔离另行检查。
