// Compatibility for reports whose create-only diff contains just a line count.
// Never show a candidate unless it reproduces the engine's exact plan ID.
function starter(file:string,name:string) {
  switch (file) {
    case "README.md": return `# ${name}\n\nWhat this project does, who it is for, and what it does not do.\n\n## Getting started\n\n\`\`\`\n# install and run\n\`\`\`\n\n## Development\n\nHow to run the tests and build.\n`;
    case "CHANGELOG.md": return `# Changelog\n\nAll notable changes to this project are recorded here. The format follows Keep a Changelog.\n\n## [Unreleased]\n\n### Added\n- First entry.\n`;
    case ".github/workflows/ci.yml": return `name: CI\non:\n  push:\n  pull_request:\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - uses: actions/setup-node@v4\n        with:\n          node-version: 22\n      - run: npm ci\n      - run: npm test --if-present\n      - run: npm run build --if-present\n`;

  }
}

export async function preview(diff:string,id:string,folder:string){
  const match=/^\+ create (.+) \(\d+ lines\)$/.exec(diff);
  if (!match) return diff;
  const file=match[1];
  const text=starter(file,folder.replaceAll('\\','/').split('/').pop() || '');
  if (!text || !globalThis.crypto?.subtle) return null;
  const bytes=new TextEncoder().encode('create|'+file+'|'+text);
  const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  const key=Array.from(hash.slice(0,8),n=>n.toString(16).padStart(2,'0')).join('');
  return key===id ? diff+'\n\n'+text : null;
}
