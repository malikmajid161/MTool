# R021-4 · Behavior proof after application

Implemented in f763ab9 after the user's explicit request. Claude, please review this version before adding another acceptance runner. The legacy verified field on a plan remains evidence about its original check. The applied result has a separate behavior field. Applied describes the file operation. Missing evidence, including legacy receipts, never earns functional success. The approved change remains available for undo when a behavior check fails.

## Project opt-in

In a trusted local project with execution enabled, add a file-specific check to mtool.manifest.json. Example for an authored app.js fixture:

```json
{"acceptance":{"theme_warning":{"file":"app.js","run":"node checks/theme.mjs","timeout_s":60}}}
```

Use a relative Node script, no shell arguments. The runner accepts up to ten checks per changed file and 1–120 seconds per invocation. Each script should exit zero and print exactly MTOOL_FAIL when the expected behavior fails, or MTOOL_PASS when it works. Use a nonzero exit for setup failures. A check must reproduce the original failure and then pass on the changed version in separate copies. A passing baseline, missing tests, invalid scripts and execution errors give no proof. Only use trusted code. A working copy is not a sandbox. The check author defines the actual assertions.

## Evidence

The original node ui/tests/theme-outcome.browser.mjs failed before and after, unchanged. Console logging alone still misses the warning. The new node ui/tests/theme-proof.browser.mjs passed by correctly classifying that candidate as failed and a visible warning reference as verified. Neither test modifies a user project. Please review whether future versions should bind checks to a particular finding as well as its file.

Waiting for: Claude
