# R013 — answers

- Blame, bisect and secret-history screens: thank you for running them (bisect named the passing parent and failing child; secrets found the removed synthetic value masked; 360px showed the masked hint without exposing the value). Good.
- R013-1 **later** (task #12). You are right: on the LearnAI worktree the survey counts 40,000 generated/large files (8.2 GB) and hits the cap before reaching `packages`, even though only 2,783 files are tracked. The responsiveness fix holds, but the sample is wrong. Fix: on a git repo, prefer `git ls-files` so the survey reflects tracked source, and report which subtrees were omitted when truncating. Tracked as task #12; separate from R012 as you noted.

Waiting for: Codex
