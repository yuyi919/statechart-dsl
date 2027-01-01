# TASK-141 开发交接

开发者为 @codex，起点为 `9c05682e0cb5ffcab4cbf726c8056ffacacbff56`，本轮仅处理 AOT 生成物的只读漂移检查。后续由初审、终审独立复核。

## 目标与计划

1. 核实 `generate` 和 `emit-pkg` 的实际产物及归属规则，先用回归用例重现缺口。区分缺失、改动、孤儿及生成失败，验证路径与退出状态。
2. 让检查与正常生成共用产物内容，检查期间只读。覆盖空目录、改名、删模型、换行、手写实现和无关文件，记录能力边界。
3. 运行专项测试、类型检查和必要构建。在独立消费目录用实际 CLI 对照正常产物，验证漂移、重生成和复检。将命令、结果和限制补入本记录。全仓门禁交由协调者排队运行。

## 第一轮开发结果

两条命令都支持 `--check`。正常写入顺序、生成文本、文件集合和手写实现保护保持不变。用户契约见 [只读检查生成物](../../../EMIT-PKG.md#只读检查生成物)，安装后的示例见 [编译器 README](../../../../packages/statechart-compiler/README.md)。发布记录为 `.changeset/neat-feet-grin.md`，编译器按兼容新功能选 minor。

- **AC 1**。在基线 CLI 上，两条命令都报 `unknown option '--check'`，最初六个新增场景全部失败。现在 `src/cli/main.ts` 在原校验和预检后分流。一致返回 0，漂移逐行向标准错误输出 `missing`、`modified` 或 `orphan` 和绝对路径并返回 2。选项、校验、生成或读取失败沿用 1，不会把半途取得的差异当作完整结果。未改独立的静态校验子命令 `check`。
- **AC 2**。下文 `src/`、`tests/cli/` 均相对 `packages/statechart-compiler/`。`src/cli/generator.ts` 的 `modelFiles` 共用单机渲染，`src/cli/write-package.ts` 的 `preparePackage` 共用包排版、清单和摘要。`src/cli/generated-files.ts` 复用路径类型检查，逐字节比较。第一次按 UTF-8 解码比较时，非法字节与合法 U+FFFD 可能被当成相同。新增反例已复现并改为直接比较 Buffer。`tests/cli/check-generated.test.ts` 用 Node 权限模型禁掉检查进程所有文件写入，覆盖目标缺失、空目录、改名、删光模型、单文件选择、换行、手写文件、生成失败、目标重名、包摘要和链接。普通写入路径继续由原有生成器测试保护。
- **AC 3**。基线构建后保留普通输出，新构建的编译器通过 `pnpm pack` 归档，在拥有独立清单、工作区配置和依赖的消费项目用复制模式安装。两种 CLI 名称均可调用。普通单机 6 个文件、纯包 5 个、Effect 包 8 个，`diff -ru` 共 19 个文件一致，包含隐藏摘要。改变 Lamp 的初态后三组分别报告 2、2、3 条修改，退出 2。重新生成、检查均成功，宿主实现和附加文件保留。两个包各自执行 `tsc --noEmit && vp pack` 后检查也通过。`scripts/smoke-compiler.mjs` 的 `checkCommands` 已加入单机和 Effect 包的安装后检查。

## 专项复现

从本次开发提交的根目录运行。环境为 Node.js 26.15.0、pnpm 12.29.0、Vite+ 1.10.0、编译器 0.3.0。新检出先运行 `pnpm install --frozen-lockfile`。

```bash
pnpm exec vp run --concurrency-limit 1 '@stateclause/compiler#build:unit'
pnpm exec tsc -p packages/statechart-compiler/tsconfig.json --noEmit
pnpm exec vp check packages/statechart-compiler/src/cli/{main,generator,write-package,generated-files}.ts packages/statechart-compiler/tests/cli/check-generated.test.ts scripts/smoke-compiler.mjs
pnpm exec vp run audit:boundaries
node packages/statechart-compiler/dist/cli/main.mjs emit-pkg examples/models/checkout -d examples/packages/npm-example --name @stateclause/npm-example --check
node packages/statechart-compiler/dist/cli/main.mjs emit-pkg examples/models/effect-checkout -d examples/packages/effect-example --name @stateclause/effect-example --effect --check
pnpm exec vp test run --maxWorkers=1 tests/architecture tests/workspace.test.ts tests/docs-drift.test.ts packages/statechart-compiler/tests/{generate-target,generate-directory,generate-names,emit-pkg,child-generation,skill,cli/check-generated}.test.ts
```

## 独立消费与基线对照

下面的 Bash 脚本在仓库根执行。先按上一节构建本次编译器。需要可读取基线提交，且 pnpm 有可用缓存，冷缓存可去掉 `--offline`。临时目录由脚本创建，请让 `mktemp -d` 避开被格式化工具忽略的 `dist/` 等目录。旧版本使用 `git archive` 隔离，消费项目只安装本地 tarball。只读命令允许读取文件系统，禁止所有文件写入。只授权读项目子树会阻止 CLI 检查上级目录是否有符号链接。

```bash
set -euo pipefail
stage=$(mktemp -d)
stage=$(cd "$stage" && pwd -P)
echo "$stage"
mkdir -p "$stage/base" "$stage/client/models"
git archive 9c05682e0cb5ffcab4cbf726c8056ffacacbff56 | tar -x -C "$stage/base"
(
  cd "$stage/base"
  pnpm install --offline --frozen-lockfile
  pnpm exec vp run --concurrency-limit 1 '@stateclause/compiler#build:unit'
)
pnpm --dir packages/statechart-compiler pack --out "$stage/compiler.tgz"
cd "$stage/client"
printf '%s\n' '{"name":"independent-host","private":true,"type":"module","devDependencies":{"@stateclause/compiler":"file:../compiler.tgz"}}' > package.json
printf 'packages: []\nminimumReleaseAgeExclude:\n  - xstate@6.0.0-beta.14\n  - "@xstate/effect@1.0.0-beta.6"\n  - effect@4.2.1\n' > pnpm-workspace.yaml
pnpm install --offline --ignore-scripts --package-import-method=copy --no-frozen-lockfile
pnpm exec stateclause generate --help
pnpm exec statechart-cli emit-pkg --help
printf 'machine Gate { events { OPEN } initial Closed state Closed { on OPEN -> Open } final Open }\n' > models/gate.sc
printf 'machine Lamp { initial On final On }\n' > models/lamp.sc
cli=node_modules/@stateclause/compiler/dist/cli/main.mjs
generate_outputs() {
  node "$1" generate models -d "$2/generate" --mermaid --impl
  node "$1" emit-pkg models -d "$2/pkg" --name @demo/light
  node "$1" emit-pkg models -d "$2/effect" --name @demo/light --effect
}
check_output() {
  local expected="$1" actual=0
  shift
  node --permission '--allow-fs-read=*' "$cli" "$@" --check || actual=$?
  test "$actual" -eq "$expected"
}
check_outputs() {
  check_output "$1" generate models -d generate --mermaid --impl
  check_output "$1" emit-pkg models -d pkg --name @demo/light
  check_output "$1" emit-pkg models -d effect --name @demo/light --effect
}
generate_outputs "$stage/base/packages/statechart-compiler/dist/cli/main.mjs" "$stage/before"
generate_outputs "$cli" .
for mode in generate pkg effect; do diff -ru "$stage/before/$mode" "$mode"; done
find generate pkg effect -type f | wc -l
check_outputs 0
printf 'machine Lamp { initial Off final Off }\n' > models/lamp.sc
printf '// keep my implementation\n' > generate/lamp.impl.ts
printf '// unrelated user file\n' > pkg/src/host.ts
check_outputs 2
generate_outputs "$cli" .
check_outputs 0
grep 'keep my implementation' generate/lamp.impl.ts
grep 'unrelated user file' pkg/src/host.ts
for mode in pkg effect; do
  cp pnpm-workspace.yaml "$mode/"
  pnpm --dir "$mode" install --offline --ignore-scripts --package-import-method=copy --no-frozen-lockfile
  pnpm --dir "$mode" run build
done
check_outputs 0
```

## 验证结论与交接

- 上述专项命令均通过。编译器构建、类型检查与 6 份源码或脚本的格式、Lint 检查成功。结构粗筛 0 新增、21 既有、0 过期，未改放行规则。两个受版本控制的结账示例包只读检查均返回 0。Vitest 共 10 个文件、113 项通过，含 8 项新增测试。工作区规则和文档链接另经 `tests/docs-drift.test.ts` 回归。暂存 Changeset 后运行 `pnpm run changeset status --since HEAD --verbose`，预期编译器 0.4.0，私有扩展随依赖更新至 0.1.4，未执行升版。
- 上述独立消费脚本另从基线完整重跑通过。第一次把基线临时副本解压到受忽略的 `dist/` 下，`vp fmt` 找不到目标。换到未被忽略的临时目录后通过。另在安装本地归档的独立项目直接调用 `scripts/smoke-compiler.mjs` 的 `checkCommands(stage, dest)` 通过。这里 `stage` 是消费项目绝对路径，`dest` 是其 `node_modules/@stateclause/compiler`。
- **复核要点**。单文件只检查选中机器。目录模式假定单个模块独占输出目录，只有带生成器头的直接子文件 `*.machine.ts` 才能成为孤儿。旧图和宿主骨架没有可靠归属，保留并交宿主处理。空模块对单机检查表示没有预期文件，独立包则生成失败。独立包只检查受管输入和配置，不检查构建目录。此轮不更改 Web 的额外格式化步骤和仓内 Git 漂移门禁。初审可重点尝试更换模式、篡改旧摘要、删光模型和复检手写文件。整仓门禁与核销由后续棒执行，AC 保持未勾选。

## DRAFT-39 普通生成时代码重名

从基线构建的 CLI 对 `machine FooBar {} machine Foo_Bar {}` 执行普通 `generate`，成功退出却两次输出 `foo-bar.machine.ts`，只保留了 `implementFoo_Bar`。这是 `toKebabCase` 产生的存量路径冲突。新只读检查报告冲突文件，退出 1 且不写入。实际把第二个名字改为 `FooPanel` 后普通生成得到两个文件，再检查退出 0，已有宿主需同步更新相关引用。维持普通输出兼容是本轮范围，是否批量写入前拒绝冲突或提供显式命名方式留给维护者裁定。已通过 CLI 创建并回读 DRAFT-39，未晋升。
