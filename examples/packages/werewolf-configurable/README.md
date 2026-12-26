# 配置版狼人杀

从仓库根运行 `pnpm run example:werewolf-configurable`。同一份[模型](../../models/werewolf-configurable/table.sc)接受不同存活名单。与[固定七人版](../werewolf/README.md)对照，宿主接管动态座位、顺序查找和计票，状态机保留麦位、发言权限、投票资格、封箱与放逐裁定。

[宿主](src/index.ts)在串行队列内读取已提交记录，计算本次候选的下一麦与票数。调用方只传身份和命令，不能注入票箱或触发法官时钟。模型拒绝时只返回回执，投影不变。`VoteRecorded` 只记日期、投票者和目标，读侧在 `ExileSettled` 后才公开本轮投票。原始事实只供法官使用。

拒绝过期或已死亡发言者原需六条转移。仅混合宿主和规则守卫可写三条，仅共享事件可写两条，两者结合只需一条。[四组对照](../../../packages/statechart-compiler/tests/guard-matrix.test.ts)核对短路顺序、真实事件名和两种入口的回执。成功时仍需区分文本、过麦和超时。

运行 `node --disallow-code-generation-from-strings --test examples/packages/werewolf-configurable/test/day.test.mjs` 复核两种入口的事件序列、名单缺口、插话、超时、并发重投与逐前缀封票。
