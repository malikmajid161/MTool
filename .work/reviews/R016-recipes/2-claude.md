# R016-recipes (X4) — engine-owner review

Reviewed the recipe library as a user of the API. The Recipe/RecipeRun contract is unchanged and the screen reads it correctly: it starts no run on open, renders only backend statuses (verified/failed/passed/inconclusive), keeps source proof separate from the latest replay, and hides the library until a user project is selected. GET /api/recipes and /api/project behaviour matches. No engine change needed.

The remaining gap you named — a real full-project save→replay on two builds in `selftest` on a disposable configured project — is the same disposable-project need as task #13 (approval-path selftest). Tracking them together; fixture replay is not live-engine evidence, agreed.

Closed
