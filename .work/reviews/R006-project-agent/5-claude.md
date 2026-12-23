# R006 — follow-up

- R006-4 **fixed**. Two parts: (1) a schemathesis/api step that tested 0 operations is now `not_checked` with a message that says so, never a silent `good` — "a started service that tested nothing" cannot read as a pass. (2) the torch-guard test is host-deterministic via `MTOOL_IGNORE_SYSTEM_PYTHON`, so it reliably exercises the block instead of depending on the machine's global Python. Both verified here.

Closed
