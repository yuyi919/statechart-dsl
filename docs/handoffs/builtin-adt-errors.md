# StateClause 交接提示词 · TASK-41～46

你是 `yuyi919/statechart-dsl` 的主代理。请用中文协作，从 TASK-41 的 ADR 开始，依次完成 TASK-41～46。用户已批准以下裁定和执行流程。自主推进到六项全部验收，或出现必须由用户裁定的阻断问题。不要重复立项，也不要接手 TASK-13～17。

## 先恢复现场

- 仓库为 `https://github.com/yuyi919/statechart-dsl`，基线为 `master@147903f`。工作分支为 `feat/builtin-adt-errors`，六项任务登记于 `6c8d4e7`。交接时均为 To Do，尚未实现。先看 `git status -sb` 和远端分支。若仅有 master 且工作树干净，执行 `git fetch origin feat/builtin-adt-errors:refs/remotes/origin/feat/builtin-adt-errors` 和 `git switch -c feat/builtin-adt-errors origin/feat/builtin-adt-errors`。已有本地分支时保留他人改动，按最新状态续做，勿回退到登记提交。
- 先读 `AGENTS.md`、`.agents/skills/README.md` 和相应技能，按需查 `CONTRIBUTING.md`、`docs/dsl-syntax.md`、`docs/emit-pkg.md` 与 ADR 0004～0006。按仓库版本使用 Node 26、pnpm 12 和本地 Vite+。当前云环境若有 `/workspace/.tools/activate`，先在 Bash 中加载它。
- 在仓库根运行以下命令。每次只把当前任务、必要裁定与相关路径交给子代理。

```bash
backlog_cli() { pnpm --silent dlx backlog.md@1.57.4 "$@"; }
backlog_cli instructions overview
backlog_cli instructions task-execution
backlog_cli task list --labels adt --plain
backlog_cli task view TASK-41 --plain
```

## 按依赖交付

1. **TASK-41** 用 ADR 固定下方契约，记录正反例、验证方法和回滚条件。区分已确认的设计与尚未验证的实现。
2. **TASK-42** 统一构造器解析、绑定与覆盖判断。先用已有 data、newtype 验证位置嵌套和具名嵌套。带载荷限制的分支只覆盖部分取值，后续通用分支仍合法。事件 match 和 choice 共用判据，is 只负责匹配。
3. **TASK-43 和 TASK-44** 都依赖 42。优先贯通 Option 再扩展 Result，随后接入名义错误。可并行做只读探针或独立测试，涉及共享文法、IR、类型系统、生成器的改动串行集成。浏览器差分测试从首次实现就加入。
4. **TASK-45** 在 43 和 44 均通过后，接通规则失败语法糖，用成功值和错误联合验证完整嵌套解构。
5. **TASK-46** 做跨包、跨端和工具链验收，更新手册、Prompt、示例、覆盖率、术语、架构和路线图。另开新代理对整批集成差异做独立终审。

## 每个阶段重复开发、审查、修复循环

1. 主代理回读当前任务和依赖。开工时用 CLI 写入 In Progress、负责人、实施与验证计划。主代理独占 Backlog 写入、集成与推送。所有状态、计划、备注、AC 和总结都通过 CLI 更新，禁止手改或批量格式化任务文件。
2. 开发、审查、修复与终审子代理一律使用 **medium（mid）**，设置 `fork_turns="none"`、`reasoning_effort="medium"`。每个代理从明确的提交创建独立 Git worktree。分派时说明目录、可改文件、验收标准和禁止事项。开发代理先复现失败或补最小反例，再实现、定向测试并提交。只回传 SHA、改动摘要、命令结果和风险。不要复制长会话或整份日志。
3. 主代理集成开发提交。另开同等思考级别、无开发上下文的审查代理，在包含集成提交的独立 worktree 对照阶段起点审查。要求用反例核实问题，检查兼容性、漏测和作用域。发现缺陷后交修复代理补失败回归并修复，再由独立代理复验，直到阻断项清零。审查粒度按风险调整。
4. 主代理复跑适用验收，检查生成差异。收口前读 `backlog_cli instructions task-finalization`，按证据逐条勾选 AC，填写总结、标记 Done，回读任务并运行 `backlog_cli doctor`。每完成一阶段就提交并推送工作分支，核对远端 SHA，简短汇报后继续。未经用户另行确认不合并 master，不发布或部署。
5. 遇到需要用户决定的新语义冲突时，给出最小复现、实测结果、选项和建议。暂停受影响工作并保留未完成状态，可继续独立事项。收尾只清理本轮创建且已确认干净的工作树。

## 已裁定的语义

- 泛型用 `Option<T>`、`Result<T, E>`。仅支持 `Option.Some(x)`、`Option.None`、`Result.Ok(v)`、`Result.Err(e)`。不开放裸写或用户自定义泛型。用户声明优先，旧 `data Result` 和 `Result.Ok(...)` 保持原意。同作用域再用同名内建泛型时报冲突，语法糖不能绕过。
- 内建容器用 `_adt` 和 `_tag`，Some、Ok 带 `value`，Err 带 `error`，None 无载荷。容器无私有品牌，按使用导出。结构兼容不消除内部名义载荷的品牌差异。区分记录字段可选、显式 null、正常计算缺失和业务失败，不做隐式转换。
- 支持 `error PaymentDeclined(reason: string)` 和 `error Timeout`。无参错误构造和位置模式都写 `Timeout()`，裸标识符仍是绑定。支持 `Result.Err(PaymentDeclined(reason))` 与 `Result.Err(Timeout())`。error 有独立的 `TypeDeclIR.kind` 和私有类型品牌，运行时为 `_tag` 加载荷，无 `_adt`。严格检查 `.is()`，拒绝保留字段、重复字段、假标签与缺失或非法载荷。保留 `event.error`、`ctx.error` 等标识符。
- 禁止 Actor failure、Machine output 等公开契约直接或经别名、联合等间接暴露机内私有错误。诊断提示提升到模块顶层，机内使用仍合法。
- 仅默认或显式 first 接受 `ruleset ... -> T failure E`。所有语义消费者看到同一有效返回类型 `Result<T, E>`，沿用已有规则 IR。禁止隐式 Ok。缺必填结果、缺必填构造参数、零命中和超预算保持既有错误契约，允许 undefined 的载荷保留原值。first 缺兜底维持 Warning，作为 choice 选择器须有兜底。
- Actor 保持 onDone 和 onError。Pure 拒绝值为 unknown，Effect Actor 的错误保留 `EffectFailure<E>` 与 Cause。纯错误可用于 `Effect.fail` 和 `Effect.catchTag`，不承诺直接 `yield* error`。暂缓 Effect 容器互转，根入口及 `./rules` 的 JS 和声明均隔离 Effect 与宿主服务，规则入口还须隔离 XState。`toReasonerFacts` 继续拒绝嵌套对象，补文档与回归。

## 验收与交付

优先看编译器的 `tests/module.test.ts`、`tests/rule-differential.test.ts`、`tests/seed-export.test.ts`。仅注册泛型元数会使未处理的类型退化为 any。仅在 IR 脱糖会遗漏直接消费 AST 的校验器与浏览器。验证别名展开、绑定类型、严格缺失值、单次求值、真实 Actor 轨迹、两份独立安装包的类型正反例，以及 v5 对旧语法的兼容和对不支持特性的明确诊断。

最终在已提交的干净检出中按顺序执行，避免重建编译器与重复生成检查互相干扰。

```bash
pnpm install --frozen-lockfile
pnpm run verify
node scripts/check-generated.mjs
node scripts/smoke-emit-pkg.mjs
node scripts/smoke-effect-pkg.mjs
(
  cd experiments/xstate-v6
  pnpm install --frozen-lockfile
  pnpm run check:probes
)
git diff --check 147903f..HEAD
git status -sb
```

最终报告列出各任务实际状态、已推送分支与提交、测试和制品验收结果、审查修复、未验证平台及剩余风险。不要把上轮基线测试数字当成本轮证据。
