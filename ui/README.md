# Mtool Workbench

React, strict TypeScript, Vite and plain CSS. Shared types are imported from `../contracts/evidence.ts`.

From the project root, install the backend and start it:

```powershell
npm install
npm run serve
```

In a second terminal:

```powershell
cd ui
npm ci
npm run dev
```

Open http://127.0.0.1:5173. Vite proxies `/api` to http://127.0.0.1:4317.

For production, run `npm run build` inside `ui/`, then open http://127.0.0.1:4317. The backend serves `ui/dist`.

Run `npm test` for acceptance and regression tests. `npm run build` includes strict type checking.

For test-only state inspection, first build the UI and start the backend, then run `npm run test:fixtures`. Open http://127.0.0.1:5174/?fixture=violation-api. The server reads the real JSON contract examples; `empty` supplies an empty history. This server and its examples are excluded from the production bundle. Browser captures and metrics are local ignored files under `test-results/`. The optional contact-sheet helper requires Python and Pillow.

See [VERIFICATION.md](VERIFICATION.md) for results and limits.
