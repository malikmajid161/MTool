# Why should a team keep Mtool?

## Decision to test

Would a developer choose Mtool again after a difficult bug if the team already pays for an editor assistant, CI and a quality gate? The proposed advantage is a shorter path from a reproduced failure to a reversible change, with a record of which user action improved. That remains a hypothesis.

The comparison starts with what the alternatives already offer. [GitHub Actions](https://docs.github.com/en/actions/how-tos/monitor-workflows/view-workflow-run-history) records job and step results. [Copilot code review](https://docs.github.com/en/copilot/concepts/agents/code-review) suggests changes a developer can apply. [SonarQube Cloud](https://docs.sonarsource.com/sonarqube-cloud/standards/managing-quality-gates/introduction-to-quality-gates) can block merges based on measured conditions. These are documentation checks. No competitor has been timed or scored.

## Questions that could change the decision

| Buyer question | Test and rejection criterion | What to do if it fails | Evidence today |
| --- | --- | --- | --- |
| Why add another tool to CI? | Give two groups equivalent bugs. Compare time from the first failure to a passing independent behavior check. Reject the speed claim if the median does not improve or the slowest cases get worse. | Remove steps that duplicate CI output. Link directly to the failing behavior and evidence. | Comparison pending |
| Could a green result hide the only file that matters? | Mix a readable file with an unknown format. Reject a healthy verdict, even when the readable file is clean. | Show what was unread and why. Keep unknown scope visible in exports. | Reproduced, fixed and retested |
| Could an issue disappear simply because the file grew? | Make the problematic file exactly 500,000 bytes. Run again, restore it unchanged and finally correct it. Reject any early fixed state. | Keep the earlier finding unresolved and preserve its first observation. | Reproduced, fixed and retested |
| Does a renamed file count as a repair? | Rename the file without changing behavior. Reject a fixed claim based only on absence at the old path. | Require a matching check. Show moved or missing separately when evidence supports it. | Open with Claude |
| Can a rule pass while users still experience a failure? | Block theme persistence. Require the theme to change and the warning to be visible if that is the agreed behavior. Console output alone fails the second condition. | Keep source evidence separate from a user-visible acceptance test. | Existing diff logs an error. A visible warning remains unproven. |
| Would an empty template count as useful documentation? | Give a new developer only the generated README. Ask them to install and launch the project. A file-presence check cannot establish success. | Label it a starter and tell the owner what to fill in and try. | Starter scope covered by UI tests. Onboarding trial pending. |
| Did CI actually run a test? | Use a project with no test script. An optional command can return success. Reject any claim of tests passed without executed test evidence. | Ask for the workflow run and observed test count. | Starter guidance added. Runtime receipt pending. |
| Can an old result outlive a changed project? | Repeat a scan, change only a relevant config, then change a rule version. Compare with an uncached run. Reject stale results. | Invalidate cached checks using their actual inputs and tool versions. | Basic repeated runs covered. Full dependency matrix pending. |
| What happens if I edit the file after approval or before undo? | Change the destination after preview and again after applying in a disposable folder. Reject overwrites of intervening edits. | Require a fresh comparison and stop on mismatch. | Needs a dedicated end-to-end race test |
| Can two reviewers reconstruct the same decision? | Compare saved JSON, UI and exported report for a partial run with no verdict. Reject undefined or contradictory output. | Preserve scope with every report and keep old receipts readable. | Null verdict reproduced and fixed. Keyboard checks completed. |
| Does a timeout leave a service running? | Set a short deadline on a disposable task. Check process and temporary-resource state after cancellation. Reject lingering workers. | Pass cancellation through to workers and release owned resources. | Windows timeout margin increased. Cleanup still under review. |
| Is custom model training worth paying for? | Blindly compare rules, retrieval with an existing model, and an optional tuned model on held-out projects. Measure correct outcomes, human corrections, latency and cost. Reject a model that only increases suggestions. | Keep the simpler option until improvement is repeatable. Obtain permission before using project data or paid providers. | No model training or paid evaluation performed |

## Proposed evaluation

1. Freeze the project versions and expected outcomes before any run. Use benign examples with correct controls, imperfect changes and unfamiliar file formats. Keep evaluation projects out of training and prompt examples.
2. Compare the team's current workflow with the same workflow plus Mtool. Rotate equivalent tasks between developers. Record abandoned attempts, permission prompts, elapsed time, interventions and the exact commands that ran.
3. Count a functional success only when the original behavior fails before the change, passes afterwards and the unaffected control still passes. For a deterministic reproduction, undo and verify that the original behavior returns. Keep documentation and scaffolding in their own category.
4. Publish separate totals for eligible cases, attempted checks, unsupported cases, skipped checks, incorrect clean verdicts, incorrect fixed claims, successful repairs and regressions. Show raw counts alongside every percentage. Timeouts and abstentions stay visible.
5. Proposed release blockers on the frozen suite are any unapproved write, lost edit, false clean verdict, false functional success or new regression. These are proposals for review, not measured field reliability. A target such as 80 percent automatic repair is premature without a denominator and baseline.

## Reproduce the first checks

- Run `node --test tests/source-coverage.test.ts` from the project root.
- Run `npm --prefix ui test -- source-list.test.tsx review-verification.test.tsx examination.test.tsx` for the report and approval views.
- See the [questions](1-codex.md), [Claude's response](2-claude.md) and [follow-up](3-codex.md) for scope and open decisions.
