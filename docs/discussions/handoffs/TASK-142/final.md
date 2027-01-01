# TASK-142 隔离终审

## 第 1 轮 · PASS，允许核销 AC 1、2、3

本棒独立终审，完整阅读 [docs/discussions/handoffs/TASK-142/development.md](development.md) 的首次开发与组合返工，以及 [docs/discussions/handoffs/TASK-142/review.md](review.md) 的开审、第一轮退回和第二轮复审。比较已验收基线 `9c05682e0cb5ffcab4cbf726c8056ffacacbff56` 与集成候选 `66078997abe39d51d0ab8dba3704f409b8179983`，本棒此前两次提交只新增 TASK-134、141 的终审记录。回读 Backlog 显示前置 TASK-132 已完成，本项仍为 In Progress，三项未勾选，无 DoD。未改 Backlog。

### 两项退回的终审结论

1. **关闭导入失效。** 对照 `ec18bc7`，当时 `packages/statechart-compiler/src/lsp/host-contracts.ts` 确实向已移除该导出的模块请求 `validateStatechartSource`。核对返工 `1e95aef` 至候选，LSP 与 TASK-134 的 `runtime/machine/replay/admission.ts` 共用 `runtime/agent-tools.ts` 的 `parseAndValidateDocument`。没有为编辑器复制判定逻辑。编译器与扩展均可构建，两个项目的类型检查都通过。扩展服务器映射的 412 项来源包含静态契约、配置解码与文档校验，机器运行时和 XState 路径为 0。
2. **关闭场景字段歧义。** `packages/statechart-compiler/src/runtime/contracts/data.ts` 继续穷举 HostContract。把空数组和非空场景分别与 `initial: null` 一起传入已构建选择器，均只拒绝 a.sc 该条，提示完整路径与进程内入口，b.sc 的初态 A 保留。协议和桌面均检查混合条目只报配置错误。相同机器在进程内仍能报 `host-protocol-status`。已对照扩展清单、两包 README 和 [设置说明](../../../VSCODE.md#按文件检查宿主契约)。

### 逐项验收

| 验收项    | 独立证据                                                                                                                                                                                                                                                                                                                                     |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC 1 通过 | `src/lsp/configuration.ts` 按文件夹边界和最内层根选择，按完整相对路径查表。无配置能力、根外文件和未绑定文件保留语言校验。字段错误含设置路径，范围为模型开头。独立消费端把能写标记的脚本路径作为契约值，收到 `host-contract-config`，未生成标记。                                                                                             |
| AC 2 通过 | `src/lsp/host-contracts.ts` 按连接缓存各根的请求。编辑或关闭取消旧发布资格，配置或根变化清缓存并复查已验证文档。实测左根挂起时可查符号，右根仍可发布。迟到回复未产生过期错误。版本 2 未保存改错、版本 3 撤销和移除根后的两边清空都已验证。                                                                                                   |
| AC 3 通过 | `src/language/workspace/configuration.ts` 区分读取设置和动态注册。对单机静态准入结果只追加错误，保留原有模块警告。协议回归覆盖联合等价、签名位置、配置读取失败重试、连续 12 版编辑、重开及取消。另在归档与 VSIX 两台服务上逐字段对照同一安装包的静态 API，重复联合换序通过，改为 boolean 时同报 `host-slot`，UTF-16 第 0 行范围为 [44, 51)。 |

## 构建与回归

仓库根，Linux x64，Node 26.15.0、pnpm 12.29.0、Vite+ 1.10.0。使用冻结依赖。编译器无缓存构建 4/4，扩展构建 5/5，VSIX 9 项。联合回归 6 文件 111/111，含 LSP 95 项及场景准入 16 项。边界粗筛 349 文件，0 新增、21 存量、0 过期。定向检查 20 文件格式、12 文件静态检查通过。生成物与差异检查通过。

```bash
export VP_RUN_CONCURRENCY_LIMIT=1 VITEST_MAX_WORKERS=1
pnpm exec vp run --concurrency-limit 1 --no-cache '@stateclause/compiler#build:unit'
test -f packages/statechart-compiler/dist/language/main.mjs
pnpm --dir apps/vscode run vsix
unzip -l apps/vscode/stateclause.vsix
pnpm exec tsc -p apps/vscode --noEmit
pnpm exec tsc -p packages/statechart-compiler --noEmit
pnpm exec vp test run --maxWorkers=1 packages/statechart-compiler/tests/lsp packages/statechart-compiler/tests/runtime/host-{scenarios,admission}.test.ts
pnpm exec vp run audit:boundaries
pnpm exec vp check --deny-warnings apps/vscode/{README.md,package.json} docs/{VSCODE.md,LIVE-MACHINE.md,EMIT-PKG.md} packages/statechart-compiler/README.md packages/statechart-compiler/src/lsp/{configuration,host-contracts}.ts packages/statechart-compiler/src/language/{main,statechart-module,workspace/configuration}.ts packages/statechart-compiler/src/runtime/contracts/{capabilities,data}.ts packages/statechart-compiler/tests/lsp/host-{configuration,contracts}.test.ts scripts/{vscode-host-contracts.cjs,smoke-vscode.mjs,vscode-host.cjs} docs/discussions/handoffs/TASK-{134,141}/final.md
node scripts/check-generated.mjs
git diff --check 9c05682 6607899
```

另在仓库根执行开发记录末段的服务器来源映射检查。复核第一轮退回的配置反例可直接使用新产物。

```bash
(
  cd packages/statechart-compiler
  node --input-type=module <<'JS'
import assert from 'node:assert/strict'
import {readFolderContracts} from './dist/lsp/configuration.mjs'
for(const scenarios of [[],[{steps:[]}]]){
  const {files}=readFolderContracts([{file:'a.sc',contract:{initial:null,scenarios}},{file:'b.sc',contract:{initial:'A'}}])
  assert.match(files.get('a.sc'),/statechart\.hostContracts\[0\]\.contract\.scenarios.*validateStatechartSource/)
  assert.deepEqual(files.get('b.sc'),{initial:'A'})
}
JS
)
```

### 真实桌面

在隔离的临时用户及扩展目录下执行下列命令，`CODE` 指向本地 VS Code 的 Electron 可执行文件。容器使用 Xvfb。VS Code 1.151.1，扩展宿主 Node 24.22.3。开发宿主为未信任双根，报告 edited、undone、cleared 均为真。检查设置与场景提示、服务重启及 48 个模型的格式化通过。独立安装使用无根窗口，安装和重载后均通过。

```bash
xvfb-run -a node scripts/smoke-vscode.mjs "$CODE" --no-sandbox
```

### 独立安装与协议反例

使用本轮与 TASK-134、141 相同的集成归档，另将 VSIX 解出并逐字节确认与服务器构建一致。以下命令可在根目录单独复现，依赖本地 pnpm 缓存。两次会话各有 6 次按根读取和 9 次诊断发布，均正常退出。测试客户端使用仓库的协议库，服务分别来自复制安装的编译器和 VSIX。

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
unzip -o apps/vscode/stateclause.vsix extension/dist/server.mjs -d "$stage"
cmp apps/vscode/dist/server.mjs "$stage/extension/dist/server.mjs"
cd packages/statechart-compiler
node --input-type=module - "$stage" <<'JS'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {existsSync,writeFileSync,mkdirSync,mkdtempSync} from 'node:fs'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {createProtocolConnection} from 'vscode-languageserver/node'
const stage=process.argv[2]
const pkg=join(stage,'client/node_modules/@stateclause/compiler/dist')
const {validateStatechartSource}=await import(pathToFileURL(join(pkg,'index.mjs')))
const source='machine Latch { actions { /* 🔧 */ stamp(k: (number | string)[]) } initial Free final Free }'
const good={actions:{stamp:{input:[{name:'k',type:'Array<string | number | number>'}]}}}
const drift=source.replace('(number | string)[]','boolean')
const invalid={initial:null,scenarios:[{steps:[]}]}
const entry=contract=>[{file:'门.sc',contract}]
const project=async(text,contract)=>(await validateStatechartSource(text,{contract})).diagnostics.map(d=>({
  code:d.code,severity:d.severity==='error'?1:2,message:d.message,
  range:{start:{line:d.line-1,character:d.column-1},end:{line:d.endLine-1,character:d.endColumn-1}}
}))
const expected=await project(drift,good)
assert.deepEqual(expected.map(x=>x.code),['host-slot'])
assert.equal(expected[0].range.start.character,drift.indexOf('boolean'))
assert.deepEqual((await project(source,{scenarios:[{steps:[]}]})).map(x=>x.code),['host-protocol-status'])
for (const file of [join(pkg,'language/main.mjs'),join(stage,'extension/dist/server.mjs')]) {
  const root=mkdtempSync(join(stage,'protocol-'))
  const folders=['west','west 2'].map(name=>{
    mkdirSync(join(root,name))
    return {name,uri:pathToFileURL(join(root,name)).href}
  })
  const [a,b]=folders.map(f=>f.uri+'/%E9%97%A8.sc')
  const disk=join(root,'west 2','门.sc')
  const marker=join(root,'ran')
  const script=join(root,'workspace.cjs')
  writeFileSync(script,'require("node:fs").writeFileSync('+JSON.stringify(marker)+',"ran")')
  writeFileSync(disk,source)
  const child=spawn(process.execPath,[file,'--stdio'],{cwd:root})
  const closed=once(child,'close')
  const conn=createProtocolConnection(child.stdout,child.stdin)
  const seen=[],requests=[]
  let finish
  let left=new Promise(resolve=>{finish=resolve}),right=entry(good)
  conn.onRequest('workspace/configuration',({items})=>Promise.all(items.map(({scopeUri,section})=>{
    if(section!=='statechart.hostContracts')return null
    requests.push(scopeUri)
    return scopeUri===folders[0].uri?left:right
  })))
  conn.onNotification('textDocument/publishDiagnostics',p=>seen.push(p))
  conn.listen()
  const notify=(key,arg)=>conn.sendNotification(key,arg)
  async function wait(check){
    for(let i=0;i<1000;i++){if(check())return;await delay(10)}
    throw Error(JSON.stringify({seen,requests}))
  }
  async function at(uri,version,start=0){
    const search=()=>seen.slice(start).findLast(p=>p.uri===uri&&p.version===version)
    await wait(search)
    return search().diagnostics.map(({code,severity,message,range})=>({code,severity,message,range}))
  }
  const refresh=()=>notify('workspace/didChangeConfiguration',{settings:null})
  try {
    const result=await conn.sendRequest('initialize',{rootUri:folders[0].uri,workspaceFolders:folders,processId:process.pid,capabilities:{workspace:{configuration:true,workspaceFolders:true}}})
    assert.equal(result.capabilities.workspace.workspaceFolders.changeNotifications,true)
    await notify('initialized',{})
    for(const uri of [a,b])await notify('textDocument/didOpen',{textDocument:{uri,languageId:'statechart',version:1,text:source}})
    await wait(()=>requests.includes(folders[0].uri))
    assert.deepEqual(await at(b,1),[])
    const symbol=await conn.sendRequest('textDocument/documentSymbol',{textDocument:{uri:a}})
    assert(symbol.length>0)
    let start=seen.length
    left=entry(invalid)
    await refresh()
    const issue=await at(a,1,start)
    assert.deepEqual(issue.map(x=>x.code),['host-contract-config'])
    assert.match(issue[0].message,/hostContracts\[0\]\.contract\.scenarios.*validateStatechartSource/)
    assert.deepEqual(await at(b,1,start),[])
    finish(entry({machineName:'Stale'}))
    for(const [version,text] of [[2,drift],[3,source]]){
      await notify('textDocument/didChange',{textDocument:{uri:b,version},contentChanges:[{text}]})
      assert.deepEqual(await at(b,version),version===2?expected:[])
    }
    start=seen.length
    left=entry(script)
    right=entry({initial:null})
    await refresh()
    assert.deepEqual((await at(a,1,start)).map(x=>x.code),['host-contract-config'])
    assert.deepEqual(await at(b,3,start),await project(source,{initial:null}))
    start=seen.length
    await notify('workspace/didChangeWorkspaceFolders',{event:{removed:folders,added:[]}})
    assert.deepEqual(await at(a,1,start),[])
    assert.deepEqual(await at(b,3,start),[])
    assert(!existsSync(marker))
    assert(!seen.some(r=>r.diagnostics.some(d=>d.code==='host-machine-name')))
    console.log(file.split('/').slice(-2).join('/'),{requests:requests.length,reports:seen.length,range:expected[0].range})
    await conn.sendRequest('shutdown')
    await notify('exit')
    assert.deepEqual(await closed,[0,null])
  } finally {
    conn.dispose()
    if(child.exitCode===null) child.kill()
  }
}
JS
```

## 集成与边界

已核对协调者在 `4593455c5736e6213b7d1d0f25a11dad356543b8` 的低并发整仓报告。任务图 38/38，159 个测试文件、1998 项通过，含隔离制品和生产 Web 检查。`git diff --name-status 4593455 6607899` 只列 TASK-141、142 的初审记录，适用于本轮三项集成代码。本棒复跑分项和生成物检查，没有重复整仓门禁。

范围限于已打开的本地模型及明示静态契约。配置错误标出设置路径，不能给出设置文件的字节位置。Windows 和 macOS 桌面未实测。无新增待登记事项。核销时可复跑双根协议探针，对照空场景字段、迟到设置和移除两根后原有错误清空的结果。
