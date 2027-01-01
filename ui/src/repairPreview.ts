/** The whole change as text, or null when a new file is named without its content. */
export function preview(diff: string): string | null {
  // The engine ships the whole new file content after the "+ create ..." header.
  return /^\+ create (.+) \(\d+ lines\)\n\n[\s\S]+/.test(diff) ? diff : diff.startsWith("+ create ") ? null : diff;
}

/** A starter clears a delivery rule. Its contents still need a project-specific check. */
export function starterTask(file: string) {
  switch (file) {
    case 'README.md': return 'Add real setup commands and try them in a fresh checkout.';
    case 'CHANGELOG.md': return 'Replace the sample entry with an actual release note.';
    case '.github/workflows/ci.yml': return 'Run the workflow on a test branch and confirm the test job actually ran.';
  }
}
