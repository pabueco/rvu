export interface DiffLine {
  type: 'hunk' | 'context' | 'add' | 'del'
  text: string
  oldLine: number | null
  newLine: number | null
}

const HEADER = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/

/** Parses a review comment's diff hunk into lines with their line numbers. */
export function parseDiffHunk(hunk: string | null | undefined): DiffLine[] {
  if (!hunk) return []
  const lines: DiffLine[] = []
  let oldLine = 0
  let newLine = 0
  for (const raw of hunk.replace(/\r\n/g, '\n').split('\n')) {
    const header = raw.match(HEADER)
    if (header) {
      oldLine = Number(header[1])
      newLine = Number(header[2])
      lines.push({ type: 'hunk', text: raw, oldLine: null, newLine: null })
    }
    else if (raw.startsWith('+')) {
      lines.push({ type: 'add', text: raw.slice(1), oldLine: null, newLine: newLine++ })
    }
    else if (raw.startsWith('-')) {
      lines.push({ type: 'del', text: raw.slice(1), oldLine: oldLine++, newLine: null })
    }
    else if (raw.startsWith('\\')) {
      // "\ No newline at end of file" isn't a line of the file.
      continue
    }
    else {
      lines.push({ type: 'context', text: raw.slice(1), oldLine: oldLine++, newLine: newLine++ })
    }
  }
  return lines
}

/** The lines a thread talks about, which GitHub puts at the end of its hunk. */
export function lastLines(lines: DiffLine[], count: number): DiffLine[] {
  const body = lines.filter(l => l.type !== 'hunk')
  return body.slice(Math.max(0, body.length - count))
}
