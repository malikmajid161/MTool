export async function unityReview(files: File[], signal?: AbortSignal) {
  const items = files.map(file => ({ file, path: file.webkitRelativePath.split('/').slice(1).join('/') }))
    .filter(({path}) => !/(^|\/)(Library|Temp|Logs|obj|node_modules|\.git)\//i.test(path))
  if (!items.some(({path}) => /\.(unity|prefab|cs\.meta)$/i.test(path) || /ProjectSettings\/ProjectVersion.txt$/i.test(path))) return
  const sources = new Set(items.filter(({path}) => /\.cs$/i.test(path)).map(x => x.path))
  const ids = new Set<string>()
  const skipped: string[] = [], empty: string[] = [], external: string[] = []
  let matched = 0, inspected = 0
  for (const meta of [true,false]) {
    for (const {file,path} of items) {
      signal?.throwIfAborted()
      if (meta ? !sources.has(path.replace(/\.meta$/i,'')) || !/\.cs\.meta$/i.test(path) : !/\.(unity|prefab)$/i.test(path)) continue
      if (file.size > 16 * 1024 * 1024) { skipped.push(path); continue }
      try {
        const text = await file.text()
        if (meta) {
          const id = /^guid:\s*([a-f0-9]{32})\s*$/im.exec(text)?.[1]
          if (id) ids.add(id.toLowerCase())
          else skipped.push(path)
          continue
        }
        if (!text.startsWith('%YAML')) { skipped.push(path); continue }
        inspected++
        let line = 0
        for (const row of text.split('\n')) {
          line++
          if (!/^\s*m_Script:/.test(row)) continue
          const place = path + ':' + line
          const id = /guid:\s*([a-f0-9]{32})/i.exec(row)?.[1]?.toLowerCase()
          if (/fileID:\s*0\b/.test(row)) empty.push(place)
          else if (id && ids.has(id)) matched++
          else external.push(place)
        }
      } catch { skipped.push(path) }
    }
  }
  return {scripts:sources.size, matched, inspected, empty, external, skipped}
}
