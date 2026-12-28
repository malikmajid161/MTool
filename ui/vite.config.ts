import { defineConfig } from 'vitest/config';
import {readFileSync} from 'node:fs';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react(), {
    name: 'workbench-guide',
    resolveId(id) { if(id==='virtual:manual')return '\0virtual:manual'; },
    load(id) {
      if(id==='\0virtual:manual')return 'export default '+JSON.stringify(readFileSync(new URL('../README.md',import.meta.url),'utf8'));
    },
  }],
  server: { proxy: { '/api': 'http://127.0.0.1:4317' } },
  test: { environment: 'jsdom', setupFiles: ['./tests/setup.ts'], restoreMocks: true },
});
