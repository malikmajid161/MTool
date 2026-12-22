# Contract requests

## Structured running check identity on 409

`ApiError` contains only `error.code` and `error.message`. Please add a structured `check_id` for `check_running` so the UI can link directly without parsing prose or making another request.

Current implementation shows the exact backend message and refreshes `/api/checks` to find the entry with status `running`. If it finishes during the refresh, the UI offers the refreshed history and a retry instead.

## Changed database fields

`changed_after_first_reading` identifies a changed row but not the fields. Please include backend-provided changed field names per reading, including removed fields. The UI currently marks unequal raw field values against the preceding reading only when the backend flag is true; it never calculates rule outcomes or amount differences.
