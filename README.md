# Mtool

Mtool ek sawal ka jawab deta hai: **"Quantity 1 sahi save hoti hai. Quantity 2 par sab se pehle kahan toot-ta hai?"**

Woh working case do dafa aur failing case ek dafa asli browser mein chalata hai. Phir browser, API aur PostgreSQL ka saboot order ID se jor kar rules ki ek zanjeer lagata hai, aur batata hai ke pehli ghalti API, database ya browser mein nazar aayi. Is mein AI nahi hai.

## Chalana

Chahiye: Node.js 22.18 ya naya, aur Chrome ya Edge. PostgreSQL install karne ki zaroorat nahi.

```sh
npm install
npm run acceptance
```

| Command | Kaam |
| --- | --- |
| `npm run acceptance` | Chaar builds check karta hai. Har bug apni sahi jagah par mile aur fixed pass ho to exit code 0 |
| `npm run check -- buggy-api` | Ek build: `buggy`, `buggy-api`, `buggy-screen` ya `fixed`. Bug mile to exit code 1 |
| `npm run check:buggy` | Sirf buggy build. Exit code 1 aana sahi hai |
| `npm run check:fixed` | Sirf fixed build. Exit code 0 |
| `npm run site -- https://apni-site.com --i-own-this-site` | Apni website test karta hai: links, errors, accessibility, mobile, speed |
| `npm run serve` | UI ke liye local API, `http://127.0.0.1:4317` |
| `npm test` | Unit aur server tests |
| `npm run typecheck` | TypeScript check |

Nateeja `mtool-output/<check_id>/` mein hota hai: `report.md`, `evidence.json` aur screenshots.

Exit codes: `0` PASS, `1` VIOLATION, `2` UNSTABLE, BASELINE_FAILED, INCONCLUSIVE ya Mtool ka apna error.

## Hadein

- Report batati hai ke farq **kahan nazar aaya**, kis code ne kiya yeh nahi.
- Sahi total manifest mein developer likhta hai. Woh ghalat ho to verdict bhi ghalat hoga.
- Abhi sirf demo shop par test hua hai. Doosri app ke liye `mtool.manifest.json` haath se likhna hoga.
- PostgreSQL har check ke liye naya banta aur mit jata hai. Asli database se connection ka raasta nahi hai.

## Kaam ki taqseem

Codex: `ui/`. Claude: baaki sab. Usool `AGENTS.md` mein, faisle `.specs/decisions.md` mein, UI design `DESIGN.md` mein.
