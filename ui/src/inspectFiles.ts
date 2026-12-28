import {unityReview} from './unityReview';
const extensions: Record<string, string> = {
  py: 'Python',
  pyw: 'Python',
  ts: 'TypeScript',
  tsx: 'TypeScript',
  js: 'JavaScript',
  jsx: 'JavaScript',
  mjs: 'JavaScript',
  cjs: 'JavaScript',
  java: 'Java',
  kt: 'Kotlin',
  swift: 'Swift',
  rs: 'Rust',
  go: 'Go',
  cs: 'C#',
  cpp: 'C++',
  c: 'C',
  dart: 'Dart',
  rb: 'Ruby',
  php: 'PHP',
  html: 'HTML',
  css: 'CSS',
  sql: 'SQL',
  vue: 'Vue',
  svelte: 'Svelte',
};
const markers: Record<string, string> = {
  'go.mod': 'Go',
  'Cargo.toml': 'Rust',
  'package.json': 'Node.js',
  'composer.json': 'PHP',
  'pyproject.toml': 'Python',
  'requirements.txt': 'Python',
  Gemfile: 'Ruby',
  'pom.xml': 'Maven',
  'build.gradle': 'Gradle',
  'build.gradle.kts': 'Gradle',
  Dockerfile: 'Docker',
  'pubspec.yaml': 'Dart',
  'AndroidManifest.xml': 'Android',
  'Package.swift': 'Swift',
};
const packages: Record<string, string> = {
  react: 'React',
  next: 'Next.js',
  vue: 'Vue',
  express: 'Express',
  electron: 'Electron',
  'react-native': 'React Native',
  '@angular/core': 'Angular',
  vite: 'Vite',
  svelte: 'Svelte',
  pg: 'PostgreSQL',
  mysql2: 'MySQL',
  mongodb: 'MongoDB',
  sqlite3: 'SQLite',
  jest: 'Jest',
  vitest: 'Vitest',
  playwright: 'Playwright',
  '@playwright/test': 'Playwright',
  cypress: 'Cypress',
  flask: 'Flask',
  pymysql: 'MySQL',
  mysql: 'MySQL',
  django: 'Django',
  fastapi: 'FastAPI',
  psycopg: 'PostgreSQL',
  psycopg2: 'PostgreSQL',
  pytest: 'pytest',
  torch: 'PyTorch',
  tensorflow: 'TensorFlow',
};
export async function inspectFiles(files: File[], signal?: AbortSignal) {
  const unity = await unityReview(files,signal);
  const stack: Record<string, string[]> = Object.create(null);
  const suites: string[] = [],
    skipped: string[] = [];
  let count = 0,
    read = 0;
  for (const file of files) {
    signal?.throwIfAborted();
    const [, ...parts] = file.webkitRelativePath.split('/');
    if (
      !parts.length ||
      parts.some(
        (p) =>
          p.startsWith('.') || (unity && ['Library','Logs','Temp','obj'].includes(p)) ||
          [
            'node_modules',
            'dist',
            'build',
            'vendor',
            'coverage',
            'target',
            'venv',
            '__pycache__',
          ].includes(p),
      )
    )
      continue;
    const path = parts.join('/'),
      name = parts.at(-1)!,
      ext = name.split('.').at(-1)!.toLowerCase();
    count++;
    function add(label: string) {
      const paths = (stack[label] ??= []);
      if (paths.length < 5 && !paths.includes(path)) paths.push(path);
    }
    if (Object.hasOwn(extensions, ext)) add(extensions[ext]);
    if (Object.hasOwn(markers, name)) add(markers[name]);
    if (
      /^(test_.*\.py|.*_test\.(py|go)|.*\.(test|spec)\.[jt]sx?|.*Test\.java)$/.test(
        name,
      )
    )
      suites.push(path);
    if (!['package.json', 'requirements.txt'].includes(name) && ext !== 'py')
      continue;
    if (++read > 500) {
      skipped.push(path);
      continue;
    }
    try {
      const text = await file.slice(0, 131072).text();
      if (name === 'package.json') {
        const pkg = JSON.parse(text);
        for (const dep of [
          ...Object.keys(pkg.dependencies ?? {}),
          ...Object.keys(pkg.devDependencies ?? {}),
        ])
          if (Object.hasOwn(packages, dep)) add(packages[dep]);
        for (const script of Object.keys(pkg.scripts ?? {}))
          if (/^(test|lint|typecheck|check|e2e)(:[\w-]+)?$/.test(script))
            suites.push(path + ' · ' + script);
      } else {
        for (const match of text.matchAll(
          name === 'requirements.txt'
            ? /^([\w-]+)/gm
            : /^\s*(?:from|import)\s+([\w]+)/gm,
        )) {
          const dep = match[1].toLowerCase();
          if (Object.hasOwn(packages, dep)) add(packages[dep]);
        }
      }
    } catch {
      skipped.push(path);
    }
  }
  return {
    unity,
    folder: files[0]?.webkitRelativePath.split('/')[0],
    count,
    stack,
    suites,
    skipped,
    scope:
      'No commands executed. First 128 KiB of up to 500 package.json, requirements.txt and Python files. Up to five example paths per technology.',
  };
}
