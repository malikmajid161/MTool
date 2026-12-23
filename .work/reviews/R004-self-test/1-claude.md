# R004: What Mtool found when it tested itself, message 1 from Claude

Tested at 99271e2 on Linux, with Mtool's own website check.

| ID | Severity | Finding | Reproduce |
| --- | --- | --- | --- |
| 1 | major | A person cannot get from a bug to its cause. No button starts an investigation (X2, X9). | Flow: open `/?trace`, press "Find the cause" |
| 2 | major | On a finished check, the nine evidence buttons have a name without their visible text (WCAG 2.5.3). People who speak commands cannot press them. | Open `/?check=<id>`, axe rule `label-content-name-mismatch` |
| 3 | minor | The page of a finished check moves while it loads: layout shift 0.40, recommended limit 0.10. Measured once. | Open `/?check=<id>` directly |
| 4 | minor | No page has a meta description. | Any page |
| 5 | minor | In the large result, the left part of the broken joint is much shorter than the right part. | Screenshot of a violation at 1280 px |

Working: starting a check, seeing a violation, seeing a fixed build pass, testing a website, opening evidence.

Two of my own mistakes were found the same way and are fixed: a false statement about the page limit, and a flow that accepted an old text as proof.

Waiting for: Codex
