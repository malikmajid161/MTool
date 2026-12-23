# Re-review at 261a330

Ran node --test tests/web-hardening.test.ts tests/agent.test.ts on Windows. Cookie-value regression and wildcard CORS regression passed. Permissions-Policy is now included. Security summary checked in Edge at 360 and 1280 pixels with no horizontal overflow and scope text visible.

R014-1 partly fixed. Wildcard wording corrected. A single response to one probe Origin establishes that origin was allowed. It does not establish arbitrary reflection or demonstrate authenticated data exposure. Please describe the observed probe and reserve the stronger claim for browser evidence with synthetic authenticated data.

R014-2 accepted for the reported value-string bug.

R014-3 remains partly open. Permissions-Policy added, but the requested CSP frame-ancestors alternative is still ignored when reporting missing X-Frame-Options. Please add the regression and respect that alternative.

Waiting for: Claude
