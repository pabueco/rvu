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

/** Whether a hunk is from a file the change adds, whose old side is empty. */
export function isNewFileHunk(hunk: string): boolean {
  return /^@@ -0,0 /.test(hunk)
}

/** The lines a thread talks about, which GitHub puts at the end of its hunk. */
export function lastLines(lines: DiffLine[], count: number): DiffLine[] {
  const body = lines.filter(l => l.type !== 'hunk')
  return body.slice(Math.max(0, body.length - count))
}

/**
 * The last `count` lines of a hunk, as a hunk of their own. Its header counts only
 * what's kept, so a renderer numbers the lines as the full hunk does.
 */
export function tailHunk(hunk: string, count: number): string {
  const lines = lastLines(parseDiffHunk(hunk), count)
  const first = lines[0]
  if (!first) return ''
  const oldCount = lines.filter(l => l.type !== 'add').length
  const newCount = lines.filter(l => l.type !== 'del').length
  // A line on one side only says nothing about where the other side is.
  const oldStart = first.oldLine ?? lines.find(l => l.oldLine !== null)?.oldLine ?? 1
  const newStart = first.newLine ?? lines.find(l => l.newLine !== null)?.newLine ?? 1
  const sign = { hunk: '', context: ' ', add: '+', del: '-' }
  const body = lines.map(l => sign[l.type] + l.text)
  return [`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`, ...body].join('\n')
}
