# Mtool local API

Base URL: `http://127.0.0.1:4317`. The server listens on this computer only. All types are in `contracts/evidence.ts`.

| Method and path | Body | Success | Errors |
| --- | --- | --- | --- |
| `GET /api/project` | none | `200 Project` | |
| `GET /api/checks` | none | `200 CheckListItem[]`, newest first | |
| `POST /api/checks` | `{"build":"buggy"}` | `202 {"check_id":"..."}` | `400 unknown_build`, `409 check_running` |
| `GET /api/checks/:check_id` | none | `200 Check` | `404 not_found` |
| `GET /api/checks/:check_id/events` | none | Server-Sent Events, one `ProgressEvent` per message | `404 not_found` |
| `GET /api/checks/:check_id/screenshots/:run_id` | none | `200 image/png` | `404 not_found` |

Any route can answer `403 local_only` for a request from another website. `POST` answers `415 json_required` for another content type.

Real example data for every state is in `contracts/examples/`. `violation.json` is the same as `violation-database.json`. Screenshots for that check are the PNG files there.

Rules for the client:
- `POST` needs `Content-Type: application/json`.
- Every error body is `ApiError`. Show `error.message` as written.
- One check runs at a time. On `409`, link to the running check with `error.check_id`.
- After a `done` event, fetch the check again. The stream closes itself.
- Amounts can be strings such as `"950.00"`. Show the raw value. Do not recalculate verdicts, totals or differences in the UI.
- In development, proxy `/api` to the base URL. The production build in `ui/dist` is served by the same server.
- To mark a changed row, use `database.changed_fields`. Do not compare the readings in the UI.
