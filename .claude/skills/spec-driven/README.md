# spec-driven

This skill turns a feature request into a sequence of small, testable changes. You approve the decisions, requirements, design and task list before implementation starts. The next session can pick up from Markdown files in your project.

## Install

Run this in your project and follow the prompts. The CLI may select your current agent automatically.

```sh
npx skills add mrismail-m/spec-driven
```

To choose specific agents, pass their IDs after `--agent`. For example, to share the skill across three agents in one project, run

```sh
npx skills add mrismail-m/spec-driven --agent codex claude-code cursor
```

| Coding agent | CLI identifier |
| --- | --- |
| Codex | `codex` |
| Claude Code | `claude-code` |
| Cursor | `cursor` |
| GitHub Copilot | `github-copilot` |
| Gemini CLI | `gemini-cli` |
| Antigravity | `antigravity` |
| OpenCode | `opencode` |
| Windsurf | `windsurf` |
| Cline | `cline` |

Add `--global` to install for your user across projects. See the [skills CLI documentation](https://skills.sh/docs/cli) for other options.

## Try it

> Use the spec-driven skill to add CSV export to the orders page. Start with the current filters and visible columns. Keep scheduled exports out of scope.

Expect questions about who can export orders and which fields they can see. Once you agree on the scope, the skill records the decisions and proposes a first slice you can run. For example, the first slice might export one filtered page. A later slice could handle all matching pages.

## What changes in your project

```text
AGENTS.md                       Project instructions for future sessions
.specs/
├── decisions.md                Accepted choices and their rationale
└── export-orders/
    ├── requirements.md     Numbered acceptance criteria
    ├── design.md           Interfaces, data flow and test strategy
    └── tasks.md            Checklist linked to the criteria
```

The skill adds guidance to an existing `AGENTS.md` or creates one. UI projects also use a root `DESIGN.md`. These planning files can change before you approve implementation.

Existing projects can keep the decision log and feature folders named in their project instructions. New projects use the layout above.

## From request to review

| Phase | What happens | Your role |
| --- | --- | --- |
| 0 · Bootstrap | Check project instructions and prepare the files above. | Share existing conventions. |
| 1 · Discovery | Inspect reference projects and compare design choices. | Choose an approach and confirm the decision log. |
| 2 · Specification | Split the feature into runnable increments. | Approve the split, then review requirements, design and tasks separately. |
| 3 · Implementation | Write a failing test, implement the change and run the checks. | Choose a refactoring focus and try the increment. |
| 4 · Review | Audit the change, consolidate findings, fix and retest. | Approve breaking or architectural fixes. |

See the [workflow](SKILL.md), [document templates](references/templates.md) and [review checklists](references/review-and-ui.md).

## Tool support

The skill is Markdown only. Research uses web or GitHub access. Implementation uses your project's test tools. Agents without parallel workers can run the review roles sequentially.

Optional companion skills include `ponytail`, `design-md`, `emil-design-eng` and `react-best-practices`. See [runtime notes](references/runtime.md) for fallbacks and permissions.

## License

[MIT](LICENSE)
