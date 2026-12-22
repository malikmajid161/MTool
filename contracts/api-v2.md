# Mtool local API: investigations and recipes

Adds to `contracts/api.md`. The same base URL, error format and access rules apply. Types: `contracts/investigation.ts`.

| Method and path | Body | Success | Errors |
| --- | --- | --- | --- |
| `GET /api/investigations` | none | `200 InvestigationListItem[]`, newest first | |
| `POST /api/investigations` | `{"check_id":"..."}` | `202 {"investigation_id":"..."}` | `400 no_violation`, `404 not_found`, `409 busy` |
| `GET /api/investigations/:id` | none | `200 Investigation` | `404 not_found` |
| `GET /api/investigations/:id/events` | none | Server-Sent Events, one `InvestigationEvent` per message | `404 not_found` |
| `POST /api/investigations/:id/proposals` | `NewProposal` | `201 Proposal` | `400 invalid_change` |
| `POST /api/investigations/:id/ask-ai` | `{}` | `202 {}` | `400 ai_off`, `409 busy` |
| `POST /api/investigations/:id/proposals/:pid/run` | `{}` | `202 {}` | `404 not_found`, `409 busy` |
| `GET /api/recipes` | none | `200 Recipe[]` | |
| `POST /api/recipes` | `{"investigation_id":"...","name":"..."}` | `201 Recipe` | `400 no_trigger`, `400 invalid_name`, `409 exists` |
| `POST /api/recipes/:recipe_id/runs` | `{"build":"fixed"}` | `200 RecipeRun`, after the run ends | `400 unknown_build`, `404 not_found`, `409 busy` |

- Checks, investigations, verifications and recipe runs share one slot. `409 busy` means that slot is in use.
- A proposal never changes the project's own files. It runs in a temporary copy.
- Show a proposal's code before offering to run it. The code runs on this computer.
- While `events` is open, reload the investigation on each message. Reload once more after `done`.

## Website checks

Types: `contracts/site.ts`.

| Method and path | Body | Success | Errors |
| --- | --- | --- | --- |
| `GET /api/site-checks` | none | `200 SiteCheckListItem[]`, newest first | |
| `POST /api/site-checks` | `NewSiteCheck` | `202 {"site_check_id":"..."}` | `400 invalid_url`, `400 not_allowed`, `400 invalid_flow`, `409 busy` |
| `GET /api/site-checks/:id` | none | `200 SiteCheck` | `404 not_found` |
| `GET /api/site-checks/:id/events` | none | Server-Sent Events, one `SiteEvent` per message | `404 not_found` |
| `GET /api/site-checks/:id/screenshots/:name` | none | `200 image/png` | `404 not_found` |

Values marked `secret` are never returned. Clear them from the form after sending.
