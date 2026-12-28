---
name: codebase-exploration
description: "只读理解代码子系统如何工作（How）、新代码应归属哪个包或层级（Where），以及从提交记录、PR、ADR 和注释追溯历史设计原因（Why / decision archaeology）。新建子系统设计用 brainstorming 或 domain-modeling，评估改动影响面用 change-impact，修缺陷用 regression-testing。"
license: MIT
---

# 代码理解与历史决策追溯

本技能只做只读调查与证据整理，不修改业务代码。若问题范围有歧义，先说明你的理解范围再开始查证，留出纠正空间。

## 模式一：How / Where（机制与归属）

用于回答“这段功能如何运行”“数据流和生命周期怎么走”“新模块应该放在哪个包/哪一层”。

1. **按真实调用链追踪**，从入口、类型/契约边界、状态所有者、副作用出口到测试逐层梳理，而不是只看目录名猜测。
2. **解释给熟悉工程但不熟悉该区域的工程师**：讲清核心抽象、模块所有权、依赖方向、关键时序/边界条件，以及改动时最容易踩的约束，让读者看完即可放心下手。
3. **归属判断（Where）**以现有模块的单一所有权和依赖方向为依据；若现有边界本身存在冲突或需要新建子系统，列出冲突、候选归属和待决问题，供后续设计判断。可选用 `domain-modeling` 或 `brainstorming`。

## 模式二：Why（历史决策考古）

用于回答“当初为什么这样设计”“为什么选了方案 A 而不是 B”“这个阈值/兼容性分支的来历”。

1. **从记录回答，而不是靠当前代码倒推。** 按需依次查阅：
   - 引入和修改目标代码的 Git 提交与 PR 讨论；
   - 仓库内的 ADR、架构说明、讨论记录与注释；
   - **若仓库已采用 Backlog.md**，通过项目的 Backlog CLI 查询相关记录，按需参考 `backlog-workflow` 的“追溯早期决策”。核对任务、文档、决策记录与归档目录。
2. **浅克隆或权限受限时显式降级**：若当前为浅克隆（如 `--depth 1`）或无法访问 PR/Issue 讨论，明确说明未查到的历史范围，禁止把猜测写成既定历史。
3. **严格区分三类信息**：
   - **记录明示**：直接引用提交、ADR、PR、Backlog ID 或 `file:line` 写明的原始理由；
   - **代码推断**：明确标注“以下为基于现行代码的推断”；
   - **记录未回答**：明确列出历史记录中缺失、无法确认的部分（以及哪些旧决策已被后续改动替代）。

Adapted from [backnotprop/pstack at b504150](https://github.com/backnotprop/pstack/blob/b5041504c48fc9b357237d79e1fb6ebcbfe277ce/skills/how/SKILL.md) (`how`, `why`) under the [MIT license](LICENSE).
