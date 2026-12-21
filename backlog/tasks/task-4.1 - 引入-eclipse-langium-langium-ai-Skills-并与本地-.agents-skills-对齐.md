---
id: TASK-4.1
title: 引入 eclipse-langium/langium-ai Skills 并与本地 .agents/skills 对齐
status: Done
assignee: []
created_date: '2026-12-21T10:22:30Z'
updated_date: '2026-12-21T10:53:43Z'
field_updated_at:
  status: '2026-12-21T10:53:43.092Z'
  content: '2026-12-21T10:53:43.092Z'
labels:
  - langium-ai
  - skills
dependencies: []
parent_task_id: TASK-4
priority: high
ordinal: 8000
workflow_history:
  - at: '2026-12-21T10:22:30Z'
    status: To Do
  - at: '2026-12-21T10:53:43Z'
    from: To Do
    status: Done
    checked: {ac: [1, 2]}
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
通过 npx skills add eclipse-langium/langium-ai 引入 Langium 4.x 与 LAI 工作流技能，明确 langium vs langium-dsl-engineering、lai-gen-language-skill vs write-statechart 的职责边界，避免指令冲突与重复。
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 引入 langium、lai、lai-gen-descriptor、lai-gen-sysprompt、lai-gen-evals、lai-gen-mcp 技能至 .agents/skills/
- [x] #2 更新 .agents/skills/README.md 与 AGENTS.md 路由说明，确保各技能边界清晰无重复
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Imported 6 official skills from eclipse-langium/langium-ai (v0.5.2 / 4f882ba: langium, lai, lai-gen-descriptor, lai-gen-sysprompt, lai-gen-evals, lai-gen-mcp) into .agents/skills/ and updated .agents/skills/README.md and AGENTS.md routing (retaining write-statechart + docs/dsl-syntax.md for .sc authoring).
<!-- SECTION:NOTES:END -->
