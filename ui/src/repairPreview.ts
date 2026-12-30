/** The whole change as text, or null when a new file is named without its content. */
export function preview(diff: string): string | null {
  // The engine ships the whole new file content after the "+ create ..." header.
  return /^\+ create (.+) \(\d+ lines\)\n\n[\s\S]+/.test(diff) ? diff : diff.startsWith("+ create ") ? null : diff;
}
