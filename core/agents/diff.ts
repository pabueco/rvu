import { parseDiffHunk, splitHunks, type DiffLine } from '../domain/diffHunk'
import type { FileChange } from '../domain/prFiles'

export interface ChangedLines {
  base: ReadonlyMap<string, ReadonlySet<number>>
  head: ReadonlyMap<string, ReadonlySet<number>>
}

const HUNK_HEADER = /^@@ -(\S+) \+(\S+) @@ ?(.*)$/
const MARKER = { context: ' ', add: '+', del: '-' } as const

/** The lines each file's patch removes (at base) and adds (at head), by path at that version. */
export function changedLines(files: readonly FileChange[]): ChangedLines {
  const base = new Map<string, Set<number>>()
  const head = new Map<string, Set<number>>()

  for (const file of files) {
    const lines = parseDiffHunk(file.patch)
    base.set(
      file.previousPath ?? file.path,
      new Set(lines.flatMap(l => (l.type === 'del' && l.oldLine ? [l.oldLine] : []))),
    )
    head.set(file.path, new Set(lines.flatMap(l => (l.type === 'add' && l.newLine ? [l.newLine] : []))))
  }

  return { base, head }
}

/** A run of removed and added lines in a hunk, as the patch has them. */
export interface ChangeBlock {
  removed: DiffLine[]
  added: DiffLine[]
}

/** The patch's change blocks, in order. A context line or a new hunk ends a block. */
export function changeBlocks(patch: string | null): ChangeBlock[] {
  const blocks: ChangeBlock[] = []
  let current: ChangeBlock | null = null

  for (const line of parseDiffHunk(patch)) {
    if (line.type === 'context' || line.type === 'hunk') {
      current = null
      continue
    }

    if (!current) {
      current = { removed: [], added: [] }
      blocks.push(current)
    }

    if (line.type === 'del') current.removed.push(line)
    else current.added.push(line)
  }

  return blocks
}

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
