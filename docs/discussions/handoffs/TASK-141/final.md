# TASK-141 隔离终审

## 第 1 轮 · PASS，允许核销 AC 1、2、3

本棒独立终审。我完整阅读了 [docs/discussions/handoffs/TASK-141/development.md](development.md) 和 [docs/discussions/handoffs/TASK-141/review.md](review.md)，包括初审在集成树无法构建而改用单项交接版的限制，以及 DRAFT-39。验收基线为 `9c05682e0cb5ffcab4cbf726c8056ffacacbff56`，集成候选为 `66078997abe39d51d0ab8dba3704f409b8179983`。相对开发交接 `9ddbedf`，本轮 CLI 源码未再改动。在隔离工作树重建候选成功，本轮直接使用集成版归档，已补上初审 `ec49b9c` 受 TASK-142 阻塞的验证。回读 Backlog 为 In Progress，三项未勾选，无 DoD。

| 验收项    | 终审结论                                                                                                                                                                                                                               |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC 1 通过 | 两个命令别名的帮助和 [检查说明](../../../EMIT-PKG.md#只读检查生成物) 与实测一致。干净退出 0，漂移退出 2 并向标准错误逐项列出 missing、modified、orphan 的绝对路径。无效输入、名字冲突或生成失败退出 1，不混报部分漂移。                |
| AC 2 通过 | 用 Node 权限禁止进程写入，并实测目录和文件的大小、修改时间不变。空目录、删除最后一个模型、改名、单文件范围、不同换行及非法字节均有覆盖。普通手写文件和宿主实现得到保留。切换至纯包时，有完整清单和匹配摘要才报告旧 Effect 文件为孤儿。 |
| AC 3 通过 | 对独立项目中两台合成机器，基线与本轮的单机 6、纯包 5、Effect 包 8 个文件逐字节相同，含隐藏清单。更换初态分别报 2、2、3 项 modified。重生成及两包各自实际构建后，三组复检均为 0。                                                       |

## 实现与边界

核对了 `packages/statechart-compiler/src/cli/`。在 `main.ts` 中，输入仍统一经过 `checkedDocuments` 和命令专有的校验，检查分支收齐结果才交给 `reportDrift`。单机读写共用 `generator.ts` 的 `modelFiles`，独立包共用 `write-package.ts` 的 `preparePackage`。检查仅调用读取与比较函数，未触达普通生成写入。普通写入仍通过 `wx` 保留已有实现，包仍预检目标和摘要。只有 CLI 增加了检查选项，公开的 `generateFromModel` 和仓内 Git 漂移脚本的用途没有变化。

- 目录输入假定模块独占输出目录。只认顶层带专属文件头的机器源码。改名移走后另放 CRLF 旧文件和手写同后缀文件，只得到一缺失、一孤儿。移走最后一个模型后报告两份旧机器，手写文件仍不在报告中。旧图和旧实现没有足够归属信息，单文件选择也不推断兄弟机器的归属。
- 独立包只检查受管源码和配置，接受正式构建后的标准 exports，忽略 dist。旧 Effect 目录按纯包核对时先报 3 份孤儿。手动改动临时副本的 core 后只剩 2 份孤儿，core 转为 modified。移走旧清单后仅报清单缺失和共同受管文件的差异，未根据可疑键推断额外路径。普通生成不会删除孤儿。

## 独立复验

Linux x64，Node 26.15.0、pnpm 12.29.0、Vite+ 1.10.0。仓库根使用冻结依赖，基线与集成编译器均构建 4/4。编译器类型检查通过，模块边界 0 新增、21 存量、0 过期。专项 6 文件 42/42，含新增 8 项。仓内两份结账示例均在只读检查下返回 0。

```bash
set -euo pipefail
pnpm exec vp run --concurrency-limit 1 --no-cache '@stateclause/compiler#build:unit'
pnpm exec tsc --noEmit -p packages/statechart-compiler/tsconfig.json
pnpm exec vp run audit:boundaries
pnpm exec vp test run --maxWorkers=1 packages/statechart-compiler/tests/{generate-target,generate-directory,generate-names,emit-pkg,child-generation,cli/check-generated}.test.ts
node --permission '--allow-fs-read=*' packages/statechart-compiler/dist/cli/main.mjs emit-pkg examples/models/checkout -d examples/packages/npm-example --name @stateclause/npm-example --check
node --permission '--allow-fs-read=*' packages/statechart-compiler/dist/cli/main.mjs emit-pkg examples/models/effect-checkout -d examples/packages/effect-example --name @stateclause/effect-example --effect --check
```

在同一候选的仓库根另开 Bash。临时基线检出要选未被格式化工具忽略的目录。消费项目有自己的工作区配置，使用复制模式安装本地包。命令假设 pnpm 缓存已齐。

```bash
set -euo pipefail
stage=$(mktemp -d)
pnpm --dir packages/statechart-compiler pack --out "$stage/compiler.tgz"
mkdir -p "$stage/client/models"
(
  cd "$stage/client"
  printf '%s\n' '{"name":"final-consumer","private":true,"type":"module","dependencies":{"@stateclause/compiler":"file:../compiler.tgz","xstate":"6.0.0-beta.14"}}' > package.json
  printf 'packages: []\nminimumReleaseAgeExclude:\n  - xstate@6.0.0-beta.14\n  - "@xstate/effect@1.0.0-beta.6"\n  - effect@4.2.1\n' > pnpm-workspace.yaml
  pnpm install --offline --ignore-scripts --package-import-method=copy --no-frozen-lockfile
)
mkdir -p "$stage/base/tree"
git archive 9c05682 | tar -x -C "$stage/base/tree"
(
  cd "$stage/base/tree"
  pnpm install --offline --frozen-lockfile
  pnpm exec vp run --concurrency-limit 1 '@stateclause/compiler#build:unit'
)
BASE="$stage/base/tree/packages/statechart-compiler/dist/cli/main.mjs"
cd "$stage/client"
cli="$PWD/node_modules/@stateclause/compiler/dist/cli/main.mjs"
pnpm exec stateclause generate --help | grep -A1 -- '--check'
pnpm exec statechart-cli emit-pkg --help | grep -A1 -- '--check'
printf '%s\n' 'machine Counter { events { NEXT } actions { note } initial Zero state Zero { on NEXT -> One / note } final One }' > models/count.sc
printf '%s\n' 'machine Door { initial Red final Red }' > models/door.sc
generate_sets() {
  node "$1" generate models -d "$2/singles" --mermaid --impl
  node "$1" emit-pkg models -d "$2/pure" --name @audit/paired
  node "$1" emit-pkg models -d "$2/dual" --name @audit/paired --effect
}
readonly_compare() {
  local expected=$1 actual=0
  shift
  node --permission '--allow-fs-read=*' "$cli" "$@" --check || actual=$?
  test "$actual" -eq "$expected"
}
compare_sets() {
  readonly_compare "$1" generate models -d singles --mermaid --impl
  readonly_compare "$1" emit-pkg models -d pure --name @audit/paired
  readonly_compare "$1" emit-pkg models -d dual --name @audit/paired --effect
}
generate_sets "$BASE" "$stage/before"
generate_sets "$cli" .
for mode in singles pure dual; do diff -ru "$stage/before/$mode" "$mode"; done
find singles pure dual -type f | wc -l
compare_sets 0
printf '%s\n' 'machine Door { initial Green final Green }' > models/door.sc
printf '// owned by host\n' > singles/counter.impl.ts
printf '// unrelated\n' > pure/src/host.ts
before=$(stat -c '%n %s %y' singles/* pure/* pure/src/* dual/* dual/src/* {pure,dual}/.stateclause.json)
compare_sets 2
test "$before" = "$(stat -c '%n %s %y' singles/* pure/* pure/src/* dual/* dual/src/* {pure,dual}/.stateclause.json)"
generate_sets "$cli" .
compare_sets 0
grep 'owned by host' singles/counter.impl.ts
grep 'unrelated' pure/src/host.ts
for mode in pure dual; do
  cp pnpm-workspace.yaml "$mode/"
  pnpm --dir "$mode" install --offline --ignore-scripts --package-import-method=copy --no-frozen-lockfile | tail -3
  pnpm --dir "$mode" run build 2>&1 | tail -2
done
compare_sets 0
```

## DRAFT-39 和归属反例

通过 CLI 回读 DRAFT-39，仍为 Draft。基线和本轮普通生成在 `FooBar` 与 `Foo_Bar` 同时出现时都会成功退出并覆盖先写出的机器，最终只剩 `implementFoo_Bar`。本轮只读检查拒绝冲突，返回 1。改为 `FooPanel` 后得到两个文件并复检通过，已有宿主须同步改引用。普通 CLI 与编程接口应在写入前整批拒绝，还是增加显式命名方式，仍待维护者裁定。该存量问题不影响本次只读要求及输出兼容性。无新增待登记项。

接上一个代码块，在相同 Bash 和消费目录继续执行。

```bash
mkdir variants
printf '%s\n' 'machine FooBar {} machine Foo_Bar {}' > variants/repeated.sc
node "$BASE" generate variants -d before-collision
node "$cli" generate variants -d after-collision
diff -ru before-collision after-collision
grep 'function implementFoo_Bar' after-collision/foo-bar.machine.ts
readonly_compare 1 generate variants -d after-collision
printf '%s\n' 'machine FooBar {} machine FooPanel {}' > variants/repeated.sc
node "$cli" generate variants -d fixed
readonly_compare 0 generate variants -d fixed
sed 's/$/\r/' fixed/foo-panel.machine.ts > fixed/archive.machine.ts
mv fixed/foo-panel.machine.ts fixed/keep.txt
printf '// local\n' > fixed/manual.machine.ts
before=$(stat -c '%n %s %y' fixed fixed/*)
readonly_compare 2 generate variants -d fixed
test "$before" = "$(stat -c '%n %s %y' fixed fixed/*)"
mv variants/repeated.sc saved
readonly_compare 2 generate variants -d fixed
readonly_compare 1 emit-pkg variants -d missing
test ! -e missing
readonly_compare 2 emit-pkg models -d dual --name @audit/paired
printf '// local\n' >> dual/src/core.ts
readonly_compare 2 emit-pkg models -d dual --name @audit/paired
mv dual/.stateclause.json saved-stamp
readonly_compare 2 emit-pkg models -d dual --name @audit/paired
```

下一棒核销前可按上文检查退出码和两种旧文件归属。整仓门禁交由协调者在 `4593455` 执行，与候选仅差两份初审记录，本棒未重复整仓门禁。
