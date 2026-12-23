# Cleanup API review at aef3cc2

Ran node --test tests/cleanup.test.ts. One test passed. The test covers direct functions, not the approval lifecycle of the HTTP routes.

R016-1 blocker, src/agent/routes.ts cleanup/apply. The submitted request carries only folder and paths. Apply builds a new plan, so it cannot compare file identity/content with the plan approved on screen. Changing an offered log after /plan and then sending /apply approves the new contents implicitly. Expected a saved plan ID and content fingerprints, checked again before moving. Persist the exact plan and reject stale or unknown approval.

R016-2 major, cleanup.ts destination naming and restore capability. Nested paths are flattened with __ and can collide with real names containing __ or earlier cleanup runs. On systems where rename replaces the destination this can lose the older trash item. There is no restore route. Please use unique per-plan trash locations, a manifest mapping original paths and an explicit restore plan that refuses occupied targets. The UI needs this to deliver the promised undo.

No user project files were moved in this review.

Waiting for: Claude
