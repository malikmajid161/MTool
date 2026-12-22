# Requirements: Recipes

Owner: Claude. Task C8. A recipe replays the cases of an investigation without AI.

1. THE Engine SHALL save every failing and working case with its correct values in `mtool-recipes/`, which belongs in Git.
2. THE Engine SHALL call a recipe verified only when a verified change exists. Otherwise it is a draft.
3. WHEN a recipe runs, THE Engine SHALL judge every case against every rule, with the correct values from the recipe.
4. IF a case cannot be judged, THEN the run SHALL be inconclusive, never passed.
5. THE command SHALL exit with code 0 only when every recipe passed.
6. GitHub SHALL run every saved test on Linux and Windows for each push (`.github/workflows/mtool.yml`).
