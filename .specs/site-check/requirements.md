# Requirements: Website Check

Status: requested by the user on 2026-12-23. Tasks C15 (Claude) and X7 (Codex) in `.specs/roadmap.md`.

## Introduction
A person gives the address of a website that they own. Mtool opens the site in a real browser, visits pages, and reports what affects visitors, with proof. No setup, manifest or access to the source code is needed.

## Glossary
- **Checker**: The Mtool website check.
- **Owner**: The person who owns the site or may test it.
- **Same_Site**: An address with the same scheme, host and port as the final address of the first page.
- **Flow**: Steps that the Owner writes, such as signing in.

## Requirements: engine (Claude)

### 1: Start safely
1.1. THE Checker SHALL accept only `http` and `https` addresses.
1.2. IF the Owner has not confirmed permission, THEN THE Checker SHALL refuse to start.
1.3. THE Checker SHALL visit one page at a time and at most the chosen number of pages, up to 50.
1.4. THE Checker SHALL open pages by address only. THE Checker SHALL click and type only in Flows that the Owner wrote.
1.5. THE Checker SHALL skip addresses that look like sign-out, delete or unsubscribe actions, and list the skipped addresses in `limits`.

### 2: Find what affects visitors
2.1. THE Checker SHALL report pages that fail to load or answer with an error status.
2.2. THE Checker SHALL report script errors and failed requests on each page.
2.3. THE Checker SHALL request each distinct link once and report broken links with their status. An external site that blocks automated requests SHALL NOT be reported as broken.
2.4. THE Checker SHALL report accessibility rules broken in the rendered page.
2.5. THE Checker SHALL open each page at 390px width and report horizontal overflow and the element that causes the overflow.
2.6. THE Checker SHALL measure first byte, load, largest paint and layout shift, and report slow pages with the measured value.
2.7. THE Checker SHALL report missing titles, descriptions and language, insecure pages and mixed content.

### 3: Report with proof
3.1. THE Checker SHALL group one cause on many pages into one finding.
3.2. THE Checker SHALL give each finding an impact, a fix and raw evidence.
3.3. THE Checker SHALL save a desktop and a mobile screenshot of each page.
3.4. THE Checker SHALL state what was not covered.
3.5. THE Checker SHALL give no overall score.

### 4: Owner's flows
4.1. WHEN the Owner gives a Flow, THE Checker SHALL run the steps in order and stop at the first failed step with a screenshot.
4.2. THE Checker SHALL never store or display a value marked secret.

## Requirements: interface (Codex)

5.1. THE Workbench SHALL offer "Check a website" and "Trace a failure" as the two starting actions on the home screen.
5.2. THE start form SHALL ask for the address, the number of pages, and the confirmation "I own this site or have permission to test it". Flows are optional and closed by default.
5.3. WHILE a check runs, THE Workbench SHALL show the current page, pages done and pages found, and add finished pages as they arrive.
5.4. THE result SHALL lead with `summary` and the problems. Each problem shows title, impact, fix and evidence.
5.5. THE Workbench SHALL filter findings by category, severity and page.
5.6. THE page view SHALL show the desktop and mobile screenshots side by side with the measured values and that page's findings.
5.7. THE Workbench SHALL show `limits` on the result, not behind a menu.
5.8. THE Flow editor SHALL add, reorder and remove steps by keyboard. A secret value SHALL be typed in a password field and cleared after sending.
5.9. WHEN no problem was found, THE Workbench SHALL say "No problems found in the pages checked", never that the site has no problems.
