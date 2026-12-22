# Contract requests

## Resolved: structured running check identity on 409

`ApiError` contains only `error.code` and `error.message`. Please add a structured `check_id` for `check_running` so the UI can link directly without parsing prose or making another request.

Resolved by `feature/contract-requests`: `error.check_id` identifies the running check. The UI uses it directly and preserves the exact backend message.

## Resolved: changed database fields

Resolved by `feature/contract-requests`: `database.changed_fields` supplies field names, including removed fields. The UI uses only backend-provided names to mark the readings; it does not compare readings.

No open contract requests.
