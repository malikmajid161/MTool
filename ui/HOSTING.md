# Hosted build

Production https://mtool-majid161.vercel.app uses a manually deployed browser build and a bundled Node function at /api/scan. Git pushes do not publish it.

From ui run npm ci and npm run build:hosted with the repository present. The guide imports the root README at build time. Stage only the contents of dist-hosted/ and a copy of hosted.vercel.json named vercel.json in a clean directory. Link that directory to the existing Vercel project mtool-majid161 and deploy production using the Vercel CLI. Never upload the repository or .env as static files.

All eight menu destinations stay on the Vercel origin. File and markup checks, text comparison and JSON formatting use the browser. Activity and Investigations use session summaries. The desktop engine still requires npm start on the computer. Process execution and project fixes are local-only until secure pairing is available. Test production with node ui/e2e/mobile-hosted.mjs from the repository root.

Public GitHub scans use the default branch commit and inspect readable text up to 2 MB per file. Skips and failed reads are counted. The website scanner follows public same-origin HTTPS links for a maximum of 30 URLs or a 40-second discovery budget. It reads HTML without executing page code. The browser sends the authorized URL to the hosted function. Do not submit credentials.
