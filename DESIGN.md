# DESIGN.md: Mtool Workbench

Mtool is a measuring instrument, not a dashboard. A developer opens it with one question: "Where did it break, and how do you know?" The first screen answers both without a click.

## 1. The signature: the joint

The three stages sit in reading order: **Browser, API, Database**. A connector, the **joint**, runs between the two values that a rule compares. The headline joint uses `violation.left` and `violation.right`; the left value can also be the expected value from the manifest.

- Rule held: one unbroken 2px line in `pass`, with an equals sign at its midpoint.
- Rule violated: the line stops, leaves a 10px gap, and continues offset 6px lower in `violation`, with a not-equals sign in the gap.
- Not evaluated: a 2px dashed line in `inconclusive`, with a question mark.

This is the only decorative device in the product. Everything around it stays quiet. Draw it in SVG, and give it a text equivalent such as "API 900 does not equal Database 950.00".

## 2. Color

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `bg` | `#EEF1F4` | `#11161C` | Page |
| `surface` | `#FFFFFF` | `#1A2129` | Comparison sheet, drawer |
| `line` | `#D3DAE1` | `#2C3641` | Hairlines, table rules |
| `control` | `#7C8894` | `#6B7987` | Input and button borders |
| `ink` | `#17212B` | `#E6EBF0` | Text |
| `muted` | `#55616D` | `#9AA7B4` | Secondary text |
| `accent` | `#1F4FD1` | `#8FB0FF` | Primary action, links, focus |
| `on-accent` | `#FFFFFF` | `#11161C` | Text on accent |
| `pass` | `#17714A` | `#6FCF9F` | Rule held |
| `pass-tint` | `#E6F4EC` | `#17332A` | |
| `violation` | `#B3261E` | `#FF8F85` | Rule violated |
| `violation-tint` | `#FBEAE8` | `#3A1F1E` | |
| `unstable` | `#8A5A00` | `#E5B454` | Unstable, varies |
| `unstable-tint` | `#FAF0DA` | `#352A14` | |
| `inconclusive` | `#55616D` | `#9AA7B4` | Missing evidence |

All text pairs above meet 4.5:1 and `control` meets 3:1 on `bg` and `surface`. Follow the system theme and offer a manual switch. Color never carries meaning alone: pair it with a word and a shape.

## 3. Type

- Interface: **IBM Plex Sans**. Evidence and values: **IBM Plex Mono** with tabular numerals. Bundle both through `@fontsource`; the app must work offline.
- Scale (size/line height): 12/16 labels, 14/20 body and tables, 16/24 lead text, 20/28 section, 28/36 verdict headline, 32/40 compared values.
- Weights: 400, 500, 600. Sentence case everywhere. No all-caps labels.
- Prose lines stay under 70 characters.

## 4. Space and shape

- 4px base: 4, 8, 12, 16, 24, 32, 48.
- Radius: 4px on controls, 6px on the drawer, 0 on the comparison sheet.
- Structure comes from hairlines and alignment. Shadow only on the drawer.
- Content width up to 1200px. Compared values share one baseline.

## 5. Motion

- One moment: when a check finishes, the joint draws in over 240ms, ease-out. Violated joints separate during the last 80ms.
- Drawer: 160ms, transform and opacity only.
- Under `prefers-reduced-motion: reduce`, show final states at once.

## 6. Words

- Verdicts: PASS "Every rule held in all three runs". VIOLATION "Rule broken, first seen at" plus the stage. UNSTABLE "Working case is not stable". BASELINE_FAILED "Working case already breaks a rule". INCONCLUSIVE "Not enough evidence".
- Say "first seen at", never "caused by". The backend observes a stage; it does not know the cause.
- Buttons name the action: "Run check", "Open evidence", "Copy SQL". Copying confirms with "Copied".
- Errors say what happened and what to do next. Show backend messages as written.

## 7. Guardrails

- No card grid of metrics, no charts, no gradients, no glass effects, no glow, no emoji, no decorative icons.
- No colored left borders on boxes. No rounded pills except the verdict word.
- No numbers that the backend did not send. No fake or placeholder data in the shipped build.
- No menu of future tools. Show only what works.
- No color, size or radius outside these tokens.
