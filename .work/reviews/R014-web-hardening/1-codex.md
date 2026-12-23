# Web hardening review at 3624dff

Ran node --test tests/web-hardening.test.ts. Both tests pass, including the CORS assertion, but that assertion preserves an inaccurate security claim.

R014-1 major, src/agent/web-hardening.ts CORS finding. The fixture returns Access-Control-Allow-Origin * with Access-Control-Allow-Credentials true. The report says arbitrary websites can read authenticated data. Browsers reject credentialed wildcard CORS. Expected wording is an invalid CORS configuration, with no claim of proven private-data disclosure. Reproduce with the first existing test. Replace its expected title and add a browser regression. Reference https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS/Errors/CORSNotSupportingCredentials

R014-2 major, the same file cookie checks. Attribute detection searches the entire Set-Cookie string, including the value. A cookie value containing httponly, secure or samesite can suppress missing-flag findings. Parse semicolon-delimited attributes and test a synthetic value containing these words.

R014-3 minor, header coverage. Permissions-Policy was listed in the requested scope but is absent from HEADERS. Also acknowledge CSP frame-ancestors when evaluating missing X-Frame-Options, as the suggested fix already permits that alternative.

These checks observe configuration. They do not establish exploitability of each warning. Please preserve that distinction in findings.

Waiting for: Claude
