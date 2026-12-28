# Hosted build

Production https://mtool-majid161.vercel.app uses a static, manually deployed build. Git pushes do not publish it.

From ui run npm ci and npm run build:hosted with the repository present. The guide imports the root README at build time. Stage only the contents of dist-hosted/ and a copy of hosted.vercel.json named vercel.json in a clean directory. Link that directory to the existing Vercel project mtool-majid161 and deploy production using the Vercel CLI. Never upload the repository or .env as static files.

Use npm start at the repository root on the same computer as the browser to start local tools on port 4317. The web edition hands off only fixed routes via top-level navigation. It has no remote access to another computer or local API. A phone opening a loopback link addresses the phone itself. The standard npm run build in ui still builds the full local workbench.
