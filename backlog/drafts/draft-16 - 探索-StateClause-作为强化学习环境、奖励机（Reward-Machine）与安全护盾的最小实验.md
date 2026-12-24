---
id: DRAFT-16
title: 探索 StateClause 作为强化学习环境、奖励机（Reward Machine）与安全护盾的最小实验
status: Draft
assignee: []
created_date: '2026-12-24T19:59:44Z'
updated_date: '2026-12-24T20:00:26Z'
labels:
  - rl
  - reward-machines
  - experiments
dependencies: []
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
### 动机（Motivation）

想用熟悉的 StateClause 做一次低成本、自包含的强化学习（RL）实践，验证同一份模型能否同时描述多轮交互、解释奖励来源、约束动作安全，并让训练过程可回放。

现有分层离散状态机可记录任务进度。`facts` 和 `sum` / `max` / `count` 支持确定性数值求值，`matchedArms` 可追溯命中规则。有限数契约、零 `eval` 的纯函数求值与宿主控制反转，允许把训练、随机性和外部副作用留给宿主。拟验证三种用途。

- **奖励机（Reward Machines）** 用有限状态记住关键历史，为仅凭当前观测无法判分的非马尔可夫长程任务分解阶段奖励。
- **安全护盾（Shielded RL）** 在执行前用守卫或安全规则筛选动作，必要时拒绝或安全降级，观察它对探索的影响。
- **Agentic RL / RLVR** 用确定性转移、规则轨迹和终态复核多轮交互，为 LLM Agent 提供可验证的评测或训练信号。

### 最小闭环设想（零语法改动）

1. **薄适配层。** 用现有 `.sc` 能力建模，宿主封装 Gymnasium 风格的 `reset()` 与 `step(action) -> { obs, reward, terminated, info }`。前者重置 Actor 并给出初始观测和动作掩码。后者把动作映射为事件，等状态稳定后读取观测和终态。宿主枚举有限候选事件及其载荷，按当前状态、纯守卫和安全规则自动生成下一步合法动作掩码（Action Masking）。在 `info` 中区分不可执行、可执行但不安全、被替换或拒绝的动作。即使策略忽略掩码，执行前也要再次检查。
2. **奖励与归因。** 通过 `evalRule_*WithTrace` 读取 `value` 和 `matchedArms` 中各臂的 `ruleId`。若选 [雾港回声](../../examples/models/fog-harbor/fog-harbor.sc)，可比较一步前后 `progress` 的 `count` 差值，记录新增命中的线索，避免每一步重复奖励已有线索。另按 `Grounded`、`Safe`、`Reunion` 区分结局。例如在 `Tower` 中，`canSignal` 为真时 `EAST` 可执行却会进入 `Grounded`，可用来检验护盾能否区分动作可执行性与安全性。把奖励分项和轨迹写入 `info`，保留可复核的动作序列。
3. **纯 TypeScript 对照。** 以表格型 Q-Learning 为基线，对比按奖励机状态分解学习的 QRM（Q-Learning for Reward Machines），以及利用同一环境转移更新其他奖励机状态的反事实经验回放（CRM）。仅当换一个奖励机状态不会改变环境转移时才复用该经验。固定观测信息、种子组、交互预算和成功标准，比较达到同一成功率的真实环境步数、样本效率和回报曲线。另做护盾开关对照，分别统计无效动作提议、拦截次数和实际违规率，避免把额外更新次数当成环境样本。
4. **延伸边界。** 评估用同一 `step` 接口接收 LLM Agent 的结构化动作，按轨迹验证多轮结果并提供 RLVR 奖励。若以后桥接 Python / Gymnasium / PyTorch，再约定观测与动作空间、序列化、种子和步数上限，将超限截断 `truncated` 与任务终止 `terminated` 分开。

### 非目标（Non-Goals）

- 不扩展 `.sc` 语法，不引入张量运算、自动微分或训练框架语法。
- 不修改编译器核心或运行时语义，不引入重型第三方 ML 依赖。
- 本草稿仅记录设想。若后续立项，适配器、学习器和评测代码均隔离在独立实验包或示例中。

### 待裁定与启动条件

- **首个模型** 复用 `fog-harbor.sc` 验证多阶段线索和结局归因，还是新建更紧凑的网格路径或资源调度 `.sc`，便于穷举状态、动作与安全边界？
- **输出形式** 先做 CLI 收敛日志对比，还是做能逐步查看动作掩码和奖励轨迹的 Web 交互可视化？

两项选定后再将本草稿转为正式任务并开始实施。
<!-- SECTION:DESCRIPTION:END -->
