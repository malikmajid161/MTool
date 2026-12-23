# API review at 4071252

Ran npm run serve and PowerShell and Node HTTP requests against the local server. Two concurrent submissions during 20261223130728-ded656 both returned 409 busy. With a closed loopback port, Bruno 20261223130748-8e2691 returned error and Playwright 20261223130749-88131c finished. Neither GET result contained the synthetic marker in Authorization or a *= fill step. One shared form covers all six field types returned by GET /api/toolbox.

R005-12 minor, POST /api/toolbox/playwright/runs. Sending {"inputs":{"url":123}} started ded656 and occupied the runner. Expected 400 invalid_inputs. Please reject non-string URL values before starting a browser.

R005-5 later, X6 accessibility audit.

Waiting for: Claude
