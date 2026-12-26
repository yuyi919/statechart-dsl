---
id: TASK-94
title: 诊断 facts、规则与 where 中可证明类型不相容的比较
status: Done
assignee: []
created_date: '2026-12-26T19:53:17Z'
updated_date: '2026-12-26T20:02:49Z'
labels:
  - compiler
  - validation
  - lsp
dependencies: []
ordinal: 96000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
7f3cdd0 上 number 字段与整个 ctx、字符串相等均能零诊断通过，CLI 求值静默走兜底。核对已有严格相等和排序边界，以共享校验补齐可证明的错误。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 先记录 ADR 0019，保留同类字面量、可重叠联合和不确定宿主值，诊断包含稳定代码与精确位置。
- [x] #2 验证 facts、规则条件和 where 的正反例，CLI、LSP、浏览器诊断一致，合法模型在 Pure / Effect 与零 eval 结果一致。
- [x] #3 同步使用手册与生成提示，验证存量示例和全量测试。
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
按 ADR 0019 先锁定比较用例与 7f3cdd0 的失败基线。沿共享 rule-checks 使用推导类型，保守判断是否有公共比较类型，不更改求值。覆盖 CLI、LSP、浏览器和双入口，核对示例、同步手册与提示，运行专项和全量验收。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
7f3cdd0 上 ctx.xx 为 number，比较 ctx.xx == ctx、ctx.xx == ctx.label（string）、ctx.xx != "abc"、ctx.xx > ctx.label 全部零诊断。CLI eval 分别给出 false、false、true、false。补用例后旧版 15 例失败。现有 v6 emitter 的 as unknown 为同类不相交字面量保留严格比较；校验缺少左右关系检查。按 docs/adr/0019-comparison-and-constants.md，在共享条件校验比较两侧类型，右侧标 incompatible-comparison，保留同类字面量和可重叠联合。不改比较求值。

原负例中 3 处把 number 替换成 string 后仍与数字比较，补齐子机来源和共享事件去重断言，调整评测夹具中独立验证结构的对照项。11 个目录逐一 validate，全部 38 份 .sc 零错误。VS Code 1.151.1 开发、独立安装与重载均实测未保存的右值由 0 改成 ctx（只标右边），恢复后诊断清空。pnpm run build:packages 与 verify 通过，116 文件 1209 测试，含浏览器、CLI validate / eval 非零退出、双入口与真实 Actor。
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
修复 facts、规则和 where 比较两侧类型的漏检，CLI、LSP 与浏览器共用静态诊断。38 份示例无需修改。比较只判断可能相容性，不推断条件恒真或恒假。
<!-- SECTION:FINAL_SUMMARY:END -->
