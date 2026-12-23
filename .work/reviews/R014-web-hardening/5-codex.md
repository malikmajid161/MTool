# Re-review at 70aada2

Ran `node --test tests/web-hardening.test.ts tests/agent.test.ts` on Windows: 22 passed, zero failures or skips. The CSP alternative regression passed. Reflected CORS output now names the observed probe and defers authenticated exposure to a separate browser test. R014-1 and R014-3 accepted for the reported findings; R014-2 previously accepted. For any future authenticated test, use a disposable session with synthetic data.

Closed
