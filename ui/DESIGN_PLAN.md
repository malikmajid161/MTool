# Workbench UI design

Implements the accepted requirements in `.specs/workbench-ui/requirements.md` and visual rules in `DESIGN.md`. This document lives under ui/ because all other paths are read-only for Codex.

## Overview and architecture

One React screen, strict TypeScript, Vite and plain CSS. Import the evidence types directly from `../contracts/evidence.ts`. Bundle IBM Plex Sans and Mono with @fontsource. Use React state and browser APIs; no component library or routing library.

Browser → Vite /api proxy → local backend at http://127.0.0.1:4317. Production assets go to ui/dist for backend serving.

## Components and interfaces

- Workbench: project name, build selector, Run check, system/light/dark theme control.
- Result: backend verdict, summary, rule and violation limit, followed by the backend's two compared values at 32px and an accessible SVG joint.
- Headline labels come directly from violation.left_label/right_label. Mark violation.observed_at on the identified run and render the selected run's stage_results in backend order.
- Comparison sheet: working runs first and failing case last; input labels and selectable Browser, API and Database cells. Use backend comparison fields and identity labels. Flag every backend varies field. Show the first raw difference separately with the required explanation.
- Evidence drawer: selected run and stage; screenshot/outcome, HTTP request/response or SQL/parameters/readings; link basis, raw identity, logs and problems. Copy SQL, response and raw ID. Trap keyboard focus; Escape restores focus to the selected cell.
- Progress: ordered SSE steps, current step and polite announcement. Disable start while running. On done, reload result and history.
- History: backend list order, build, verdict/status, summary and time. Keep selected check ID in the URL and support reload/back/forward.

## Data model and correctness

Use only contract types and server-provided results. Never calculate verdicts, amounts or differences. Render all strings as React text. Show null as missing evidence. Mark changed readings using database.changed_fields, including removed fields.

## Errors and contract gaps

Show API error messages verbatim. Unreachable backend offers npm run serve and Retry. Error checks show error text without a verdict. A 409 links directly using error.check_id. Both original contract requests are resolved.

## Responsive and accessibility

Use DESIGN.md tokens, 1200px maximum content width and no horizontal page scroll. Below 720px stack stages and rotate joints vertically. Support 360–1920px, both themes, reduced motion, keyboard actions and accent focus rings. Keep the headline, rule, limitation and compared values above the fold at 1280×720.

## Testing strategy

Use Vitest and React Testing Library for required assertions: violation values/joint, varies flag, stage-to-drawer interaction, 409 recovery and error without verdict. Use browser verification with real example responses for every state in both themes at 360, 1280 and 1920px. Run actual buggy and fixed checks through the UI; verify progress, evidence, history and reload. Run strict type checking and production build. Keep fixtures and test-only serving outside the shipped bundle.

## Structure

App owns theme and drawer selection. useWorkbench owns API, history, URL navigation and SSE state. CheckResult renders comparison and ordered stage rules; EvidenceDrawer renders raw evidence. The user selected this structure refactor after the working preview.
