export async function preview(diff: string, _id: string, _folder: string): Promise<string | null> {
  // The engine ships the whole new file content after the "+ create ..." header.
  return /^\+ create (.+) \(\d+ lines\)\n\n[\s\S]+/.test(diff) ? diff : diff.startsWith("+ create ") ? null : diff;
}
