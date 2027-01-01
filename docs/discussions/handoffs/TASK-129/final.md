# TASK-129 终审 · 五项独立交付与汇合验证

**第一轮 RETURN 给父项开发棒，修订后交初审棒独立复验，再回终审。** AC 1 暂不通过。AC 2 的产品行为验证通过，本轮不授权父项核销任何 AC。无 DoD 条目。问题集中在交接与回退步骤，无须修改语言、运行时或已通过的产品用例。

我是独立终审者。在全新隔离工作树完整对读父项 [development.md](development.md) 和 [review.md](review.md)，复核五项子任务各自的两份输入、任务 CLI 记录与本轮终审结果。基线 `e67a713`，开发合并版 `a253edb`，父项交接 `22a1227`，初审 `da5f2bf`，本轮整合起点及复验候选 `68ce554e87e0c646be98b7ed30b34451e3a58dd8`，含 TASK-130、132。回读六项均为 In Progress，未写 Backlog。

## AC 1 · 单项撤回后必须仍可通过文档检查

| 子项及本轮记录                  | 开发提交  | 最新结论    | 集成补验                                                           |
| ------------------------------- | --------- | ----------- | ------------------------------------------------------------------ |
| [129.1](../TASK-129.1/final.md) | `278eabe` | RETURN 开发 | 正常版本流程消费 Changeset 后，开发交接的相对链接失效              |
| [129.2](../TASK-129.2/final.md) | `5712b53` | RETURN 开发 | 单独撤回新增源码和回归测试后，开发交接仍链接这两份文件             |
| [129.3](../TASK-129.3/final.md) | `9208fd9` | PASS        | 已核对手册模型、生成和真实运行。另有一条范围外事项转开发棒查重登记 |
| [129.4](../TASK-129.4/final.md) | `04cf35f` | PASS        | 同一归档经两个仓外宿主安装、检查和运行                             |
| [129.5](../TASK-129.5/final.md) | `5036b5f` | PASS        | 取消、异常、漏清理、忽略信号与重复清理均有实测                     |

### 复现和退回原因

按开发记录的临时索引脚本，在 `e67a713` 单独应用再撤回各补丁，在 `a253edb`、`025c99f` 和 `68ce554` 单独撤回再恢复，往返 Git 树全部相同。五项连同 `f2763ec` 重放得到 `d2804f433e9ce08ecc731f7e259250cd331e7291`。两棒的 Git 结果均可复现。

但开发记录“需要撤回时按对应提交反向应用”会把子项的开发记录和 Backlog 变更一并撤掉。初审只检查了往返，未验证中间的实际交付状态。整合候选中父项开发记录第 9 至 13 行仍链接各子项。逐一撤回完整提交，五个独立副本的相对链接检查全部失败。保留 Backlog 和交接历史，仅撤回产品、测试、手册与发布记录，129.3 至 129.5 均通过，129.1、129.2 仍因表列链接失败。前者也会阻止正常版本 PR，已在临时副本执行 `pnpm run version-packages` 验证，详见对应终审记录。

以下从仓库根复验。使用临时索引，不改当前交付或已有记录。每轮都在重新应用补丁前运行仓库的真实链接检查，未调整断言或时限。`keep` 为真表示保留交接与任务历史。输出依次为开发提交、是否保留记录、测试退出码和关键结果。

```bash
python3 - <<'PY'
from subprocess import check_output, run
from tempfile import TemporaryDirectory
import os
ref = "68ce554"
for commit in "278eabe 5712b53 9208fd9 04cf35f 5036b5f".split():
    for keep in [False, True]:
        with TemporaryDirectory() as directory:
            env = dict(os.environ, GIT_INDEX_FILE=directory + "/index")
            def git(*args, data=None):
                return check_output(["git", *args], env=env, input=data)
            skip = ["--exclude=backlog/*", "--exclude=docs/discussions/handoffs/*"] if keep else []
            patch = git("diff", "--binary", commit + "^", commit)
            git("read-tree", ref)
            git("apply", "-R", "--cached", *skip, data=patch)
            git("checkout-index", "--all", "--prefix=" + directory + "/")
            run(["pnpm", "install", "--offline", "--frozen-lockfile"], cwd=directory, check=True, capture_output=True)
            result = run(["pnpm", "exec", "vp", "test", "run", "--maxWorkers", "1",
                          "tests/docs-drift.test.ts", "-t", "repository docs contain no broken relative Markdown links"],
                         cwd=directory, capture_output=True, text=True)
            lines = result.stdout + result.stderr
            print(commit, keep, result.returncode, [line for line in lines.splitlines() if "AssertionError:" in line or "Tests  " in line], flush=True)
            git("apply", "--cached", *skip, data=patch)
            assert git("write-tree") == git("rev-parse", ref + "^{tree}")
PY
```

### 交回后的最小复验

1. 129.1 和 129.2 的开发棒可并行，各自只需修本项交接中会消失的目标。两份记录无共同写入点，单独撤回其中一项时，另一项的目标仍在。129.1 另按自己的终审记录核对版本流程，129.2 核对撤回后的两个原文件定位。初审分别复核。
2. 父项开发棒请保留上轮 Git 证据并修订回退指引。明确区分历史补丁实验和实际撤回，后者保留 Backlog 与交接历史。给出候选、操作范围和撤回后检查。不要让使用者执行会删除证据的整提交回退。以新候选复验五个单项撤回状态，保留记录的五次检查须全部通过。无需让删除历史的反例变绿。链接检查只验证目标文件存在。若撤回后手册小节也会消失，历史记录宜同时给出原提交及小节定位。
3. 父项初审棒独立核查修订后的操作、撤回中间状态与恢复后的树，确认当前候选的文档检查通过。仅改记录可复用本轮产品证据。129.3 另需按对应终审文末处理既有可选守卫的结构提示，核对登记编号。该项不计入本轮交接缺陷。

## AC 2 · 汇合后的产品行为

五项单独复验见表中各记录。额外把同一模型的漏逗号和比较错误同时提交给新构建的编辑器、Live 和 MCP。重跑父开发的相等例、初审的反向大于等于例，另加正向小于等于例。每组先报两个定位诊断且不给修复。仅补逗号后有一次操作，应用后零诊断。连续 OPEN 输入 2 和 1，先停 Locked 且不赋值，再到 Open 且 a、b 分别为 1、2。

三组各 10 次 MCP 调用均通过。四种工具对原文同报 `invalid-source`，只有回放失败设 `isError`。随后验证 `invalid-event`、`step-limit`、`assertion-failed`、`invalid-arguments`，同进程仍能成功回放并校验。与 [MCP 结果约定](../../../MCP.md#结果与错误) 一致。TASK-130 的预算细节未改变这里的错误分类，TASK-132 的可选契约未改变上述默认绑定和清理结果。文法和既有合法示例无需迁移。

Linux、Node 26.15.0、pnpm 12.29.0、Vite+ 1.10.0。以下为在仓库根的独立复验步骤。先审阅再运行记录内的脚本。

```bash
set -eo pipefail
pnpm run build:packages
pnpm exec vp run audit:boundaries
node scripts/check-generated.mjs
pnpm run changeset status --since=e67a713 --verbose
doc=docs/discussions/handoffs/TASK-129/development.md
sed -n '/^($/,/^)$/p' "$doc" | bash -e
sed -n '/^($/,/^)$/p' "$doc" | sed 's/event.generation == ctx.generation/ctx.generation >= event.generation/g;s/"=="/">="/g' | bash -e
sed -n '/^($/,/^)$/p' "$doc" | sed 's/event.generation == ctx.generation/event.generation <= ctx.generation/g;s/"=="/"<="/g' | bash -e
pnpm exec vp test run --maxWorkers 1 packages/statechart-compiler/tests/{mcp-server,mcp-simulation,source-replay,validation-boundaries,guides,numeric-live}.test.ts
pnpm exec vp test run --maxWorkers 1 packages/statechart-compiler/tests/{diagnostic-codes,diagnostic-targets,code-actions,editor-feedback,lsp/guard-comparison,guard-editor,structure,outline-contracts,generate-target,guard-tools,live-machine,emit-pkg}.test.ts tests/docs-drift.test.ts
GOMAXPROCS=2 pnpm exec vp test run --maxWorkers 1 packages/statechart-compiler/tests/{builtin-guard,count-validation,invoke,numeric-live,simulate,structure}.test.ts tests/workspace.test.ts tests/docs-drift.test.ts
```

构建 7/7，结构审计 330 文件、875 条边，无新增及过期项，生成物无差异。Changesets 汇合后编译器和扩展均为 minor。上述专项依次为 116/116、211/211、117/117，范围有重叠。沿调用链复核语言层、同目录服务与真实宿主，未见新增反向依赖。桌面验收限于 Linux。未发布、未推送，也未对五种撤回组合分别跑整仓。

## 整仓门禁归属

- 查阅了 `e34df34` 的并发门禁失败输出。原来 9 个失败中，文档链接问题来自 TASK-130 开发交接的函数调用写法。核对该文件修订后，本轮文档检查通过。其余 8 个为超时，分别为 symbol-editor 两项、emit-pkg 两项、guides 两项、live-machine-differential 和 numeric-live 各一项。上述专项以及 129.2 的 455 项、129.4 与 129.5 的 48 项包括全部失败文件，均以原阈值通过。
- DRAFT-34 已记录三次 CLI 启动在高负载下超时，DRAFT-36 已记录双目标守卫编译与消费的耗时。前者可单 worker 复跑，后者可独立运行原文件或上述 117 项组合。本轮均通过。是否拆分用例或独立设定时限仍待维护者裁定。
- 核查协调者在 `c53e855` 上排队执行的 `VP_RUN_CONCURRENCY_LIMIT=1 VITEST_MAX_WORKERS=1 pnpm run verify` 结果，38/38 任务成功，151 文件 1913/1913，静态检查、隔离包和生产冒烟均通过。用 `git diff --name-only c53e855..68ce554` 确认只有父任务记录、父项两份交接及 TASK-130 初审记录不同。本轮在候选上另外独立执行了上述专项与生成物检查。整仓通过对应未撤回的工作树，不能消除前述单项撤回与版本消费后的失败。

## 第二轮隔离终审 · PASS

**本轮取代首轮退回。父项允许核销 AC 1、2，无 DoD 条目。** 我在新的隔离工作树完整通读父项 [development.md](development.md)、[review.md](review.md) 和本页首轮裁决，也逐项读完 TASK-129.1 至 TASK-129.5 各自的开发、初审和终审记录。共同基线 `e67a713`，首审整合版 `68ce554`，退回后起点 `fd04d96`，开发补验退回 `01804ba`，修订汇合 `05e1ca1`，父项补证 `1937e89`。本轮起点及复验候选为 `36877c3a477ee4dc8b9670644b1cb5377d96e7e8`。回读六项均为 In Progress，未改 Backlog。

### AC 1 通过 · 在恢复前验收

**旧反例。** 用父开发第一段脚本对 `a253edb`、`025c99f`、`68ce554` 复核往返，五项重放均得 `d2804f4`。另从 `fd04d96` 取本页第一轮脚本，逐一展开 `68ce554` 的撤回副本。整提交撤回五次都使父开发记录断链。保留历史再撤回，只有 129.1 和 129.2 失败。复验了消费 Changeset、撤回新增源码及测试、单独交付缺少后续终审记录三个问题。修订 `55510c3`、`0e203ef`、`05e1ca1` 均只改记录，前两项各自的四种状态检查均已通过，具体步骤见两项本轮终审。

**候选。** 核对父开发表列五处手册标题、历史行号和实际反向补丁。单项交付从共同基线分别应用原提交和对应的记录修订。单项撤回从本轮整合版出发，保留 Backlog 和全部交接，仅撤销交付文件，各自恰为 4、8、2、1、2 个。逐一在恢复之前调用仓库链接测试，单独交付 5/5，保留历史撤回 5/5。十次恢复均与对应起始树相同，分别为 `58e2ec0`、`f582dc0`。链接检查只核对目标文件，撤回后章节按开发表中的原提交定位。已消费版本记录时需重新核对补丁范围。

另展开四份独立副本，全部冻结安装并重新构建 7/7。测试包含对应版本的文档用例，各行计数有重叠。

| 副本状态            | 运行的编译器测试     | 结果  |
| ------------------- | -------------------- | ----- |
| 只交付 129.1 和修订 | diagnostic-codes     | 19/19 |
| 从整合版撤回 129.1  | lsp/guard-comparison | 53/53 |
| 只交付 129.2 和修订 | lsp/guard-comparison | 52/52 |
| 从整合版撤回 129.2  | diagnostic-codes     | 20/20 |

仓库根用 Bash、Python 3 和已有离线缓存执行。前两段按固定提交复现旧反例与候选。重建上表时，沿用开发记录 `CHECK129` 的 `cases` 前两行和导出步骤，在每次恢复前进入对应的 `copy` 根目录，依表设置 `casefile` 并执行第二组命令。

```bash
set -eo pipefail
git show fd04d96:docs/discussions/handoffs/TASK-129/final.md | sed -n '/^python3 - /,/^PY$/p' | bash -e
export INTEGRATION=36877c3
doc=docs/discussions/handoffs/TASK-129/development.md
sed -n '/^python3 <<.CHECK129./,/^CHECK129$/p' "$doc" | bash -e
unset INTEGRATION
```

```bash
pnpm install --offline --frozen-lockfile
VP_RUN_CONCURRENCY_LIMIT=1 pnpm run build:packages
pnpm exec vp test run --maxWorkers 1 "packages/statechart-compiler/tests/$casefile.test.ts" tests/docs-drift.test.ts
```

### AC 2 通过 · 同一模型经过编辑器、Live 和 MCP

- **129.1 与 129.2 本轮均通过。** CLI 和离线 Chromium 对 21 个模型的诊断逐项一致。再用相等、反序大于等于、正序小于等于三种比较分别运行父开发混合错误探针。漏逗号时均定位两处且拒绝提取，补逗号后仅一次操作，实际应用后零诊断。连续输入 2、1，Live 从 Locked 保持原值，再进入 Open 且 a、b 为 1、2。三组各 10 次 MCP 调用核对了四个工具的共同诊断、静态与回放的 `isError` 差别、事件、预算、预期和参数错误分类，以及同进程成功恢复。TASK-130、132 合并后该路径仍兼容。
- **129.3、129.4、129.5 首轮通过结论维持。** 重跑手册 Gate，静态校验通过，结构层三条 `UNSUPPORTED_STRUCTURE` 且定义为空，生成后实际观察到 waiting、waiting、ok。结构专项另验简单模型、错误目标和缺少初值。重跑 Live 手册的正常、两种漏释放、忽略信号和重复释放对照，正常取消与异常分别为 `Cancelled done`、`Loading error`，两次漏清理均在收尾前断言失败，忽略信号的任务仍打印两次迟到数据。复核默认独立包的手册、同一归档两次安装及类型正反例记录并重跑 emit-pkg 专项。两个包管理器的仓外安装和 Linux VS Code 桌面沿用首轮实测。本轮未重新安装桌面或双宿主，未发布。

Linux、Node 26.15.0、pnpm 12.29.0、Vite+ 1.10.0。包构建 7/7，目录审计 330 文件、875 条边，新增和过期均为 0。定向检查 17 文件通过，受管生成物无差异。下列两组专项分别为 15 文件 315/315 和 4 文件 84/84，未放宽时限。

```bash
set -eo pipefail
pnpm run build:packages
pnpm exec vp run audit:boundaries
node scripts/check-generated.mjs
doc=docs/discussions/handoffs/TASK-129/development.md
sed -n '/^($/,/^)$/p' "$doc" | bash -e
sed -n '/^($/,/^)$/p' "$doc" | sed 's/event.generation == ctx.generation/ctx.generation >= event.generation/g;s/"=="/">="/g' | bash -e
sed -n '/^($/,/^)$/p' "$doc" | sed 's/event.generation == ctx.generation/event.generation <= ctx.generation/g;s/"=="/"<="/g' | bash -e
sed -n '/^node --input-type=module/,/^JS$/p' docs/discussions/handoffs/TASK-129.3/development.md | bash -e
sed -n '/^set -eo pipefail$/,/^)$/p' docs/discussions/handoffs/TASK-129.5/final.md | bash -e
pnpm exec vp test run --maxWorkers 1 packages/statechart-compiler/tests/{diagnostic-codes,diagnostic-targets,lsp/guard-comparison,structure,live-machine,outline-contracts,guard-editor,code-actions,symbol-editor,editor-feedback,mcp-server,mcp-simulation,source-replay,validation-boundaries}.test.ts tests/docs-drift.test.ts
pnpm exec vp test run --maxWorkers 1 packages/statechart-compiler/tests/{emit-pkg,live-machine-differential,builtin-guard,numeric-live}.test.ts
git diff --exit-code c53e855 36877c3 -- . ':(exclude)backlog/**' ':(exclude)docs/discussions/handoffs/**'
```

### 门禁与范围外记录

已核对协调者在 `c53e855` 的低并发整仓日志，38/38 任务、151 文件 1913/1913，静态、隔离包和生产烟测通过。此提交和首轮 `68ce554` 相对本轮候选均仅有 Backlog 与交接差异。整仓结果归属该次执行，本轮另跑上述专项，未对十种中间态逐一执行整仓门禁。

- 已回读 DRAFT-34、DRAFT-36。多次 CLI 启动和双目标守卫编译在高负载下可能超时，本轮单 worker 原时限复测通过，仍待裁定是否拆分或独立计时。
- 首轮 129.3 的待登记项已回读为 DRAFT-37。默认守卫的结构提示仍可能让宿主误要求回调。本轮重跑 129.3 终审中的退款 Live 探针，按 `contracts.slots.optional` 省略绑定得到 Approved，覆盖 fast 为 false 得到 Review。改码或澄清提示仍待裁定。
- 本轮 129.1 另有一项既存事件发送诊断待原开发棒查重登记。详见 [129.1 终审](../TASK-129.1/final.md) 的基线与候选对照。无参发送可保留前缀并省略空括号。此项与宿主声明及 invoke 的验收范围分开跟踪，登记后请回链编号。
