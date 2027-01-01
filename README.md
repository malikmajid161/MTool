# Mtool

Mtool ek sawal ka jawab deta hai: **"Quantity 1 sahi save hoti hai. Quantity 2 par sab se pehle kahan toot-ta hai?"**

Woh working case do dafa aur failing case ek dafa asli browser mein chalata hai. Phir browser, API aur PostgreSQL ka saboot order ID se jor kar rules ki ek zanjeer lagata hai, aur batata hai ke pehli ghalti API, database ya browser mein nazar aayi. Check aur investigation mein AI nahi hai.

## Chalana

Chahiye: Node.js 22.18 ya naya, aur Chrome ya Edge. PostgreSQL install karne ki zaroorat nahi.

```sh
npm start
```

Yeh ek command packages install karti hai, interface banati hai, Mtool chalati hai aur browser khol deti hai. Dobara chalayein to sirf wahi karti hai jo badla ho. Rokne ke liye `Ctrl+C`.

Mtool clone kar ke chalta hai (native TypeScript, koi build step nahi). Server sirf `127.0.0.1` par sunta hai aur apne computer ke ilawa koi request nahi leta (Origin/Host check). CLI ke liye `node src/cli.ts --help` saare commands ki list deta hai, `--version` version.

| Command | Kaam |
| --- | --- |
| `npm start` | Poori application |
| `npm run acceptance` | Chaar builds check karta hai. Har bug apni sahi jagah par mile aur fixed pass ho to exit code 0 |
| `npm run check -- buggy-api` | Ek build: `buggy`, `buggy-api`, `buggy-screen` ya `fixed`. Bug mile to exit code 1 |
| `npm run check:buggy` | Sirf buggy build. Exit code 1 aana sahi hai |
| `npm run check:fixed` | Sirf fixed build. Exit code 0 |
| `npm run site -- https://apni-site.com --i-own-this-site` | Apni website test karta hai: links, errors, accessibility, mobile, speed |
| `npm run investigate -- buggy` | Bug ki wajah dhoondta hai: kaunsa input, kaunsi database write, kaunsi line. AI nahi chahiye |
| `npm run verify -- <investigation> fix.json` | Aap ka fix alag copy mein test karta hai: pehle, fix ke saath, fix hata kar |
| `npm run team -- <investigation> --allow-runs` | AI agents fix dhoondte hain, faisla test karta hai. `.env` mein `GROQ_API_KEY` chahiye |
| `npm run fix -- <investigation> p1` | Fix ka plan dikhata hai. Aap `yes` likhein to asli file badal kar dobara test karta hai |
| `npm run undo -- <investigation> p1` | Fix wapas nikalta hai |
| `npm run recipe -- save <investigation> "Naam"` | Bug ko hamesha ke test mein badalta hai |
| `npm run recipe -- run fixed` | Saare saved tests chalata hai |
| `npm run serve` | UI ke liye local API, `http://127.0.0.1:4317` |
| `npm run selftest` | Mtool apna hi UI khud istemal karke test karta hai |
| `npm test` | Unit aur server tests |
| `npm run typecheck` | TypeScript check |

Nateeja `mtool-output/<check_id>/` mein hota hai: `report.md`, `evidence.json` aur screenshots.

Exit codes: `0` PASS, `1` VIOLATION, `2` UNSTABLE, BASELINE_FAILED, INCONCLUSIVE ya Mtool ka apna error.

## Poore project ka health review

```sh
npm run health                                          # Mtool khud, ya --project se aap ka project
npm run health -- https://github.com/owner/project      # GitHub ka koi bhi project
```

Har masla file aur line ke saath aata hai: kya ghalat hai, kyun, aur kya theek karna hai. Saath 32 senior roles ki nazar se khulasa bhi hota hai. GitHub ka code sirf parha jata hai, chalta nahi. Us ke tests bhi chalane hon to `--allow-runs` likhein, magar sirf aise project par jis par bharosa ho. `--ai` se model bhi code parhta hai, us ki raaye "opinion" likhi aati hai.

## Project agent: koi bhi folder

```sh
npm run examine -- "C:\raasta\mera-project"                # sirf parhta hai
npm run examine -- "C:\raasta\mera-project" --allow-runs   # tests, services aur page bhi chalata hai
```

- Khud samajhta hai ke andar kya hai, aur khud chunta hai ke kaun se tools lagenge.
- Bohat si failures ki ek hi wajah ho to ek hi masla dikhata hai.
- Yaad rakhta hai: naya masla, theek hua, ya wapas aaya.
- Jo file nahi badli us ka kaam dobara nahi karta, aur ek waqt mein ek bhaari kaam karta hai.
- Sab kuch ek copy mein chalta hai jis mein `.env`, keys aur local database nahi hote.
- `torch` jaise bohat bare packages khud download nahi karta.

## Apna project test karna

```sh
npm run init -- "C:\raasta\mera-project"
```

Mtool aap ka project temporary database ke saath chalata hai, form aap ke diye hue values se bharta hai, aur dekhta hai ke API ne kya jawab diya, database mein kya likha gaya aur page par kya dikha. Phir har rule aap se confirm karwata hai aur `mtool.manifest.json` likhta hai. Us ke baad:

```sh
npm run investigate -- current --project "C:\raasta\mera-project"
npm start -- --project "C:\raasta\mera-project"
```

Chahiye: Node.js, FastAPI ya Flask project, PostgreSQL, aur aisa form jis ka API JSON mein nayi row ki ID wapas kare.

- Aap ke asli database se connection nahi hota. Code mein database ka pata pakka likha ho to Mtool chalane se inkaar karta hai.
- `.env` ke secrets (Stripe, email waghera) test mein `mtool-disabled` ban jate hain. Kisi aur naam se rakha hua secret pakra na jaye, is liye setting file dekh lein.
- React ya Vite ka page alag server par ho to Mtool dono chala kar aapas mein jorta hai.
- Abhi support nahi: login ke peeche wala form, MySQL, MongoDB, aur Node aur Python ke ilawa zabanein.

## Toolbox: 30 tools, ek hi jagah

Browser, API, database, logs aur AI ke tools. Har tool ka form aur natija ek jaisa hai: masla, file aur line, kyun, aur kaise theek karein.

```bash
npm run tools                                                     # sab tools aur un ki haalat
npm run tool -- axe url=http://localhost:3000                     # ek tool chalana
npm run tool -- lighthouse --install url=http://localhost:3000    # pehli dafa install ke saath
npm run tool -- database query="SELECT * FROM orders" --project "C:\\mera\\project"
npm run tool -- check mera-check                                  # kai tools ek timeline mein
```

- Tool tabhi install hota hai jab aap use karein, aur Mtool ke apne folder mein, aap ke project mein nahi.
- k6, Ollama, Java aur Python khud install karne hote hain. Mtool batata hai kya kam hai.
- Sentry, Loki, Jaeger, Langfuse, Microcks aur MLflow ko aap ke server ya account ka pata chahiye. Sentry aur Langfuse abhi asli account ke saath test nahi hue.
- Database sirf parha jata hai. Prisma Studio mein tabdeeli asli hoti hai.
- Passwords aur keys kahin save nahi hote.

## Fix ke baad: kaun si purani records kharab hain?

```bash
npm run affected -- <investigation> <change> "postgres://..."
```

Mtool har purani record ko purane aur theek code se dobara chalata hai. Jawab teen hain: kharab (saboot ke saath), theek, ya faisla nahi ho sakta. Aap ka database sirf parha jata hai.

## Windows par app ki tarah kholna

`Mtool.cmd` par double-click karein. Desktop aur Start menu mein rakhne ke liye: `npm run shortcut`. Hatane ke liye: `npm run shortcut -- --remove`.

## Hadein

- Check batata hai ke farq **kahan nazar aaya**. Wajah `investigate` aur `verify` se sabit hoti hai.
- Fix sirf aap ki approval se lagta hai. Test fail ho to asal file wapas aa jati hai. Mtool khud commit, push ya deploy nahi karta.
- Ek fix ek file mein ek jagah badalta hai.
- AI agents abhi kisi asli model ke saath test nahi hue.
- Sahi total manifest mein developer likhta hai. Woh ghalat ho to verdict bhi ghalat hoga.
- Demo shop aur teen chote sample projects (Express, React + Express, FastAPI) par test hua hai. Bare asli projects par abhi nahi.
- PostgreSQL har check ke liye naya banta aur mit jata hai. Asli database sirf tab khulta hai jab aap khud "affected" ya database tool ke liye connection dein, aur tab bhi sirf parhne ke liye.

## Kaam ki taqseem

Codex: `ui/`. Claude: baaki sab. Usool `AGENTS.md` mein, faisle `.specs/decisions.md` mein, UI design `DESIGN.md` mein.

## MCP — doosre tools/agents se connect

Mtool ek MCP server bhi deta hai (stdio), taake koi bhi MCP client Mtool ki analysis direct use kar sake — koi
code AI ko bheje bagair. Chalana:

```sh
npm run mcp
```

Read-only tools: `mtool_survey` (languages/layout/services), `mtool_context` (cross-file import graph: blast
radius, orphans, cycles, hubs), `mtool_secrets` (git history mein committed secrets, masked). Har tool ko
`folder` chahiye — project ka absolute path. Mutating cheezein (cleanup apply, fix) MCP par **nahi** hain; wo
sirf approval-gated HTTP API par rehti hain.

## License

MIT — dekhein [LICENSE](LICENSE). © 2026 Muhammad Majid Ali.

## AI gateway: keep data on your machine

When AI is off (no `GROQ_API_KEY` or `MTOOL_AI_KEY`), Mtool does nothing on the network for reviews. Static checks, detectors, repairs and reports are all local.

When you turn AI on, everything that would leave the machine goes through an **egress gateway** you control from `.env`:

- `MTOOL_AI_URL` — which service to call. Default is Groq. Point it at an OpenAI-compatible endpoint on your own machine (Ollama: `http://127.0.0.1:11434/v1`) or your company's internal proxy.
- `MTOOL_AI_ALLOWED_HOSTS` — a comma list. The gateway refuses to send anywhere else. Set it to `127.0.0.1,my-company-proxy.local` to make sure Groq is never contacted, even by accident.
- `MTOOL_AI_DRY_RUN=1` — the gateway logs what **would** be sent and returns a clear "no data left" marker. Nothing actually goes out. Useful for one-time audits.
- `MTOOL_AI_AUDIT=/path/to/calls.jsonl` — one JSONL line per call with time, host, model, byte counts and token usage. Off by default; nothing is written without this variable.
- `MTOOL_AI_LOG_BODIES=1` — add the (already sanitized) messages to the audit log, for a full record. Off by default, because the log would grow quickly.

Every outbound message is **sanitized** first (credentials, AWS/GitHub/Stripe keys, JWTs, emails, public IPs removed; `127.0.0.1` kept). The test `tests/ai-gateway.test.ts` proves nothing leaks, even for crafted bodies.
