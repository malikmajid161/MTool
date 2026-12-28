# Hosted build

Production https://mtool-majid161.vercel.app uses a static, manually deployed build. Git pushes do not publish it.

From ui run npm ci and npm run build:hosted with the repository present. The guide imports the root README at build time. Stage only the contents of dist-hosted/ and a copy of hosted.vercel.json named vercel.json in a clean directory. Link that directory to the existing Vercel project mtool-majid161 and deploy production using the Vercel CLI. Never upload the repository or .env as static files.

All eight menu destinations stay on the Vercel origin. File and markup checks, text comparison and JSON formatting use the browser. Activity and Investigations use session summaries. The desktop engine still requires npm start on the computer. Live crawling, process execution, and fixes are local-only until secure pairing is available. Test production with node ui/e2e/mobile-hosted.mjs from the repository root.
