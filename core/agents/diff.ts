import { parseDiffHunk, splitHunks, type DiffLine } from '../domain/diffHunk'
import type { FileChange } from '../domain/prFiles'

const HUNK_HEADER = /^@@ -(\S+) \+(\S+) @@ ?(.*)$/
const MARKER = { context: ' ', add: '+', del: '-' } as const

/** What the agent reads as `diff.txt`: every line numbered on both sides, and one id per hunk to cite. */
export function numberedDiff(files: readonly FileChange[]): string {
  let hunkNumber = 0
  const out: string[] = []

  for (const file of files) {
    out.push(fileHeading(file))

    for (const hunk of splitHunks(parseDiffHunk(file.patch))) {
      hunkNumber++
      out.push(hunkHeading(hunkNumber, hunk.header), ...hunk.lines.map(numberedLine))
    }
  }

  return out.join('\n')
}

function fileHeading(file: FileChange): string {
  const name = file.previousPath ? `${file.previousPath} → ${file.path}` : file.path
  const notes = file.patch === null ? [file.status, 'no text diff'] : [file.status]

  return `== ${name} (${notes.join(', ')})`
}

function hunkHeading(number: number, header: string): string {
  const [, oldRange, newRange, section] = header.match(HUNK_HEADER) ?? []
  const heading = `@@ h${number} -${oldRange} +${newRange} @@`

  return section ? `${heading} ${section}` : heading
}

function numberedLine(line: DiffLine): string {
  const base = String(line.oldLine ?? '').padStart(5)
  const head = String(line.newLine ?? '').padStart(5)
  const marker = MARKER[line.type as keyof typeof MARKER]

  return `${base}${head} ${marker}${line.text}`
}
