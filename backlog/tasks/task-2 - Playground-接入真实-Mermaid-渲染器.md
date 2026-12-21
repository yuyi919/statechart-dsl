---
id: TASK-2
title: Playground 接入真实 Mermaid 渲染器
status: Done
assignee: []
created_date: '2026-12-21T05:46:07Z'
updated_date: '2026-12-21T05:51:08Z'
labels:
  - web
  - playground
  - mermaid
dependencies: []
priority: medium
type: feature
ordinal: 2000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
apps/web playground 目前只用 <pre id="mermaid-source"> 显示 .mmd 文本（apps/web/src/main.ts:35，4 个 demo 各自 mmdEl.textContent = …），没有任何图形渲染。接入浏览器端 mermaid 渲染器：动态 import(mermaid)，切换 demo 时渲染 SVG；Mermaid 源码保留在默认折叠的 <details> 中；渲染失败显示错误并回退源码文本。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 apps/web 以 catalog + dependencies 声明 mermaid，tests/workspace.test.ts 通过
- [x] #2 切换 4 个 demo 均渲染出 SVG，Mermaid 源码位于默认折叠的 details 内
- [x] #3 渲染失败时界面显示错误并回退源码，不抛未捕获异常
- [x] #4 vp check 0 error 0 warning 且 pnpm run verify 全绿
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 查 mermaid 最新版本，写入 pnpm-workspace.yaml catalog 与 apps/web dependencies，pnpm install --no-frozen-lockfile 2. index.html 增加渲染容器与 details 折叠源码面板 3. 新增独立模块（如 src/mermaid-view.ts）封装动态 import + initialize + render + 错误回退，main.ts 切换 demo 时调用 4. style.css 补充容器样式 5. 跑 vp check / pnpm run verify，核对 workspace.test.ts 依赖声明规则
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
实施完成（主工作树，未提交）。1) 依赖：pnpm-workspace.yaml catalog 新增 mermaid 13.0.0（npm latest）；apps/web/package.json dependencies 新增 mermaid catalog:；pnpm install --no-frozen-lockfile 后 pnpm-lock.yaml 仅新增 mermaid 相关条目（+483 / -0）。2) apps/web/index.html：新增 div#mermaid-diagram.mermaid-view 渲染容器；原 pre#mermaid-source 包进 details.mermaid-source + summary「Mermaid 源码」，默认折叠，id 保留。3) 新增 apps/web/src/mermaid-view.ts：renderMermaid(container, source) 首次调用才动态 import mermaid（模块级缓存 promise，加载失败清缓存以便重试）；initialize startOnLoad false + securityLevel strict 只执行一次；每次渲染唯一 id mermaid-diagram-N，token 机制丢弃过期结果；catch 后容器内显示 div.mermaid-error（role=alert，含原始 message）+ pre.code-view 源码回退，不 throw。4) apps/web/src/main.ts：新增 showMermaid(source)（仍写 mmdEl.textContent，再 void renderMermaid），4 个 demo 分支与初始 mountDemo(traffic) 全部改用，XState 逻辑零改动。5) apps/web/src/style.css：新增 .mermaid-view / .mermaid-view svg (max-width 100%) / .mermaid-error / .mermaid-source 样式。 验证：vp fmt 后无格式差异；vp check 0 warning 0 error；pnpm run verify 全绿（7 文件 19 用例通过、smoke:packages、smoke:production、check）。浏览器实测（Chromium, http://127.0.0.1:5173）：初始渲染 svg#mermaid-diagram-1，details.open 为 false；依次切 parallel/order/risk/traffic 均重新渲染（id 2/3/4/5，容器内始终 1 个 svg），page errors 为空；向 renderMermaid 传非法 stateDiagram 文本后容器显示「Mermaid 渲染失败：Error at line 2, column 23 ...」并回退 pre 显示原始源码，无 svg、无未捕获异常，切回 traffic 后正常恢复。 风险：mermaid 13 按需分包，build 产出大量 lazy chunk（首屏不阻塞，首次渲染才拉取分片）；securityLevel 保持 strict；未做预渲染或 SSR。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Playground 接入浏览器端 mermaid 13.0.0 渲染器：catalog + apps/web dependencies 声明，apps/web/src/mermaid-view.ts 封装动态 import（模块级缓存、initialize 一次、每次渲染唯一 id + token 防旧图覆盖）、render 失败时容器显示 role=alert 错误并回退源码文本且不抛异常；index.html 增加 #mermaid-diagram 容器与默认折叠的 <details> 源码面板；main.ts 4 个 demo 统一走 showMermaid()，XState 逻辑零改动。主代理复核：vp check 0 error 0 warning、pnpm run verify 13/13 任务与 19 用例全绿、smoke:packages/production 通过；浏览器实测（preview 5199 + dev 5173）4 个 demo 各渲染 1 个 svg、id 递增、details.open=false、非法 mermaid 文本触发错误框 + 源码回退且随后可恢复正常渲染。风险：mermaid 走按需分包（最大 chunk 287 kB / gzip 106 kB），首切 demo 有一次加载延迟；securityLevel 保持 strict。
<!-- SECTION:FINAL_SUMMARY:END -->
