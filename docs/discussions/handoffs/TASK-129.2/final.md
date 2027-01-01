# TASK-129.2 终审 · 守卫比较提取

**第一轮 PASS。允许核销 AC 1、2。无 DoD 条目。** 我作为独立终审，在新工作树完整对读了本项的 [development.md](development.md) 和 [review.md](review.md)，按 CLI 回读的 In Progress 任务核对验收。共同基线 `e67a713`，开发 `5712b53`，初审 `90b9b9d`。本轮起点及整合候选为 `68ce554e87e0c646be98b7ed30b34451e3a58dd8`，包括 TASK-130 和 TASK-132。

## 判定依据

- **AC 1**　实际调用注入的 `CodeActionProvider`，在 `transition-guard-comparison` 的符号范围请求 quickfix。数值相等用例的四处版本化编辑按原顺序传入事件字段和上下文字段，重建后无错误。真实 Actor 先留在 Locked 再进入 Open。六种比较符、参数反序、字符串及布尔判异均覆盖。VS Code 的开发宿主和隔离安装版也实测了未保存缓冲中的同一操作，确认更改和撤销后磁盘内容一致。
- **AC 2**　`packages/statechart-compiler/src/language/quick-fixes/guard-comparison.ts` 在同一直接事件边的方括号内检查单个运算符和两端路径，限定唯一事件与直接声明的同类标量。`statechart-code-actions.ts` 对照服务端诊断，`quick-fix-preview.ts` 验证同目录快照，`editor-preview.ts` 在恢复路径仍拒绝删除任一已识别叶节点并复核旧引用。独立检查了恢复分支的改动对旧分臂编辑和 F2 的影响。相关回归及同名、缺字段、截断、短路、同目录未保存冲突、失效快照测试都通过。逐字核对已有守卫、规则、注释和 CRLF，未见替换非目标内容。提取符合 ADR 0021，未改变文法或执行语义。

## 复验

Linux x64、Node 26.15.0、pnpm 12.29.0，VS Code 1.151.1，扩展宿主 Node 24.22.3。按以下命令在仓库根复跑。将 `CODE` 设为已解包的 Linux 桌面程序绝对路径，Xvfb 和 xvfb-run 放在 PATH 内。无头容器采用仓内 VSIX CI 的启动参数。

```bash
pnpm run build:packages
pnpm --dir apps/vscode run vsix
unzip -l apps/vscode/stateclause.vsix
pnpm exec vp run audit:boundaries
pnpm exec tsc -p packages/statechart-compiler --noEmit
pnpm exec vp check packages/statechart-compiler/src/language/{editor-preview,statechart-code-actions,quick-fixes/guard-comparison}.ts packages/statechart-compiler/tests/lsp/guard-comparison.test.ts scripts/vscode-host.cjs apps/vscode/README.md docs/VSCODE.md .changeset/stale-chefs-tie.md
xvfb-run -a node scripts/smoke-vscode.mjs "$CODE" --no-sandbox --disable-dev-shm-usage
pnpm exec vp test run --maxWorkers 1 packages/statechart-compiler/tests/{lsp/guard-comparison,lsp/workspace-phase,editor-feedback,symbol-editor,completion,completion-context,diagnostic-codes,diagnostic-targets,code-actions,error-binding,formatter,formatter-models,skill,guard-editor,guard-validation,predicate,predicate-actor,live-machine}.test.ts tests/docs-drift.test.ts tests/architecture tests/workspace.test.ts
```

编译器构建 7/7，VSIX 9 项。TS、格式和边界审计通过。开发宿主、安装版及重载通过，探针报告比较诊断两次、成功提取一次。开发宿主还检查了 48 份格式化模型。桌面环境有 D-Bus 等后台日志，探针断言及进程退出均成功。专项共 21 文件 455/455，包含此前并发门禁超时的两项 `symbol-editor` 以及初审提到的分臂修复，未增大时间上限。计数以本轮全部合入后的版本为准。

另按 `packages/statechart-compiler/tests/lsp/guard-comparison.test.ts` 的 `open`、`fixes`、`TextDocument.applyEdits` 步骤，在编译器包内用 `node --input-type=module` 对 `./dist/index.mjs` 做 17 组对照。起点是初审的 M，把 `max: number` 写成 `max: number = 1`，请求的诊断数据另填无关名字。下列变体各自从起点替换一处。

- 初审的四个正例，另加不同机器声明同名谓词、改为 `ctx.max>=event.n`、左侧行尾注释和右侧块注释共七个。每例都得到四处编辑，生成本机 `atLeast`。在 `loadLiveMachine(fixed, { machine: "M" })` 后依次发送 n 为 0 和 1 的 GO，反序例用 2 和 1，均先停 A 再到 B。首次对多机版本未指定目标得到预期的 `machine-required`，显式选 M 后重跑全部通过。
- 初审的缺字段、重名和组合条件三个反例，另加后接未闭合机器、内部事件同名、重复触发器、字段异型、带参同名守卫、追加 or 守卫、夹带缺逗号赋值，十例均无操作。

本轮未测试其他桌面平台。不安全或局部信息不足时不提供建议，仍可手写谓词。前次打包超时的单独验证见 TASK-129.4，整仓对照由父项记录。

## 最新裁决 · 集成补验后 RETURN 给开发

**本裁决取代第一轮 PASS，暂不核销 AC 1、2。无 DoD。** 编辑器功能证据仍成立。此次退回针对独立撤回所需的交接记录。父项终审在同一候选 `68ce554` 复验撤回状态时发现，保留历史记录并撤回本项交付内容后，仓库文档检查失败。

[开发记录](development.md) 第 14 行和第 20 行分别链接本次新增的 `packages/statechart-compiler/src/language/quick-fixes/guard-comparison.ts` 与 `packages/statechart-compiler/tests/lsp/guard-comparison.test.ts`。两文件均随 `5712b53` 撤回。实际运行的 `tests/docs-drift.test.ts` 第 56 行首先报告前一条相对链接失效。独立复验可在仓库根执行以下命令，临时索引与副本均不影响原工作树。

```bash
set -eo pipefail
candidate=68ce554
copy=$(mktemp -d)
(
  export GIT_INDEX_FILE="$copy/index"
  git read-tree "$candidate"
  git diff --binary 5712b53^ 5712b53 | git apply -R --cached --exclude='backlog/*' --exclude='docs/discussions/handoffs/*'
  git checkout-index --all --prefix="$copy/"
)
(
  cd "$copy"
  pnpm install --offline --frozen-lockfile
  pnpm exec vp test run --maxWorkers 1 tests/docs-drift.test.ts -t 'repository docs contain no broken relative Markdown links'
)
```

**整改与复验范围**　请开发棒保留历史提交和路径，将撤回后不存在的两份文件用行内代码标明，或提供等效的稳定定位方式。请勿保留已撤回的实现或放宽链接检查。用新候选在普通状态和上述单项撤回状态下分别复跑链接检查，交初审并回到终审。仅调整记录时可复用第一轮的 VS Code 和代码操作实测。

## 第二轮隔离终审 · PASS

**本轮取代上次集成退回。允许核销 AC 1、2，无 DoD 条目。** 我在新的隔离工作树完整阅读了本项 [development.md](development.md)、[review.md](review.md) 和本页的通过与补验退回记录，也读了父开发棒第二次退回的复现步骤。共同基线 `e67a713`，原开发 `5712b53`，第一次修订 `0e203ef`，父项退回 `01804ba`，第二次修订 `05e1ca1`，复审 `852e6af`。本轮起点及复验候选为 `36877c3a477ee4dc8b9670644b1cb5377d96e7e8`。

### 两次退回均已复现并消除

- 旧整合版 `68ce554` 只撤回本项八个交付文件，保留 Backlog 与交接时，真实链接检查停在实现文件。按 `tests/docs-drift.test.ts` 中的链接表达式遍历本项开发记录，完整缺失集为 `src/language/quick-fixes/guard-comparison.ts`、`tests/lsp/guard-comparison.test.ts`，均在编译器包内。
- 在 `e67a713` 仅应用 `5712b53` 与 `0e203ef`，真实检查停在本项 `final.md`。同样遍历得到的另一条断链是 `../TASK-129/final.md`。加入 `05e1ca1` 后两份裁决仍不在副本中，链接通过。原提交的实现第 64 行、用例第 11 行、手册第 99 和 103 行，以及 `fd04d96`、`01804ba` 中的历史裁决均能独立读取。
- 本轮在合并与独立两个版本上分别检查交付和撤回实际状态，4/4 通过。撤回时两份新增文件均已移除，重放后两个索引各自恢复原树。未修改链接规则。定位原文需保留相关提交历史。

仓库根运行以下命令。旧例的非零退出应只对应上述断链。复现合并副本普通状态时先检出本轮候选。

```bash
set -eo pipefail
doc=docs/discussions/handoffs/TASK-129/development.md
git show fd04d96:docs/discussions/handoffs/TASK-129/final.md | sed -n '/^python3 - /,/^PY$/p' | bash -e
unset NEXT_FIX
sed -n '/^python3 <<.ISOLATED./,/^ISOLATED$/p' "$doc" | bash -e
export NEXT_FIX=05e1ca1
sed -n '/^python3 <<.ISOLATED./,/^ISOLATED$/p' "$doc" | bash -e
unset NEXT_FIX
export CANDIDATE=36877c3
doc=docs/discussions/handoffs/TASK-129.2/development.md
sed -n '/^python3 - .*PY/,/^PY$/p' "$doc" | bash -e
sed -n '/^python3 - .*ISOLATED/,/^ISOLATED$/p' "$doc" | bash -e
unset CANDIDATE
```

### 编辑器与组合验证

Linux、Node 26.15.0、pnpm 12.29.0。逐层核对 `StatechartCodeActions` 的服务端诊断和版本校验、`guardComparisonFix` 的转移边与类型识别、`quickFixPreview` 的目录快照重建，以及 `preservesBindings` 在语法恢复时对已解析叶节点和旧引用的保护。复跑包含新增 44 例、旧分臂操作、F2 和跨端诊断的组合专项，15 文件 315/315。另在独立交付版和撤回解析提示版各自重新构建，守卫与文档检查分别 52/52、53/53。复验命令见父项本轮记录。

- **AC 1 通过。** 另用初审的 M，把 max 初值设为 1，按测试的 `open`、`fixes`、`TextDocument.applyEdits` 在编译器包中直接调用构建后的服务。初审四个正例加另机同名谓词、字段反序且无空格、运算符两侧有行尾和块注释，共七例。请求数据另填无关名称，均获得四处编辑并生成本机 `atLeast(a: number, b: number)`。实际应用后用 `loadLiveMachine` 选择 M，正序依次发送 GO 的 n 为 0、1，反序用 2、1，均先留在 A 再到 B。
- **AC 2 通过。** 首轮十个反例另加共享触发器及同名 ruleset，共十二例均无操作。原测试逐字比对未修改的规则、守卫、注释、CRLF，且同目录脏缓冲或失效快照不能通过预检。本轮修订只动记录，沿用首轮 Linux 桌面和独立 VSIX 结果，未重复桌面测试。守卫超出单事件、两端直接同类标量的适用范围时仍需手写谓词。
