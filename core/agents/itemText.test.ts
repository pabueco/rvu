import { describe, expect, it } from 'vitest'
import { fileChange, item } from '../testing/builders'
import { commentPlace, commentTarget, itemForAgent, itemForGitHub, itemPlace, linesAfter } from './itemText'
import type { CodeLines, ItemReference, LinesCode, Reference } from './references'

const route: Reference = { kind: 'lines', path: 'server/export.ts', at: 'head', start: 20, end: 21 }
const handler: Reference = { kind: 'lines', path: 'server/errors.ts', at: 'base', start: 2, end: 2 }
const file: Reference = { kind: 'file', path: 'lib/csv.ts' }
const comment: Reference = { kind: 'comment', threadKey: 'o/r#214:t:T1' }
const other: Reference = { kind: 'item', itemKey: 'i2' }

const cutOff = item({
  key: 'i3',
  title: 'A failure halfway saves a cut-off file',
  text: 'Rows go out with 200 before the query ends [1].',
  references: [route, handler, file, comment, other],
  labels: ['Bug', 'Export'],
  code: { base: 'b1', head: '4f2a1c9aaaa', snapshot: false },
})

const codeOf = ({ at }: CodeLines): LinesCode =>
  at === 'head'
    ? { kind: 'diff', hunk: '@@ -20 +20 @@\n-  send(csv)\n+  stream(csv)' }
    : { kind: 'file', text: 'one\n  res.status(500)\nthree\n' }

describe('itemForAgent', () => {
  it('is the key, title, labels and text, then each reference with its code', () => {
    expect(itemForAgent(cutOff, { number: 214 }, codeOf))
      .toBe(`i3: A failure halfway saves a cut-off file (PR #214, read at 4f2a1c9)

Labels: Bug, Export

Rows go out with 200 before the query ends [1].

[1] \`server/export.ts:20-21\`
\`\`\`diff
@@ -20 +20 @@
-  send(csv)
+  stream(csv)
\`\`\`

[2] \`server/errors.ts:2\` before this PR
\`\`\`
  res.status(500)
\`\`\`

[3] \`lib/csv.ts\`

[4] comment o/r#214:t:T1

[5] item i2`)
  })

  it("ends with the developer's note", () => {
    const noted = item({ answer: { kind: 'agree', note: 'Only for v2.', at: '' } })

    expect(itemForAgent(noted, { number: 1 }, () => null)).toMatch(/\n\nThe developer's note: Only for v2\.$/)
  })

  it("leaves out an agent's note, labels when there are none, and code that can't be read", () => {
    const done = item({ answer: { kind: 'done', note: '', at: '', by: { name: 'Codex', note: 'Fixed' } } })

    expect(itemForAgent(done, { number: 1 }, () => null)).toBe(
      'i1: Drops rows (PR #1, read at h1)\n\nThe last page is never sent [1].\n\n[1] `server/export.ts:20`',
    )
  })

  it('names no commit for code that was never committed', () => {
    const uncommitted = item({ code: { base: 'b1', head: 'h1', snapshot: true } })

    expect(itemForAgent(uncommitted, { number: 1 }, () => null).split('\n')[0]).toBe('i1: Drops rows (PR #1)')
  })
})

describe('itemForGitHub', () => {
  const names = { urlOf: () => null, titleOf: () => 'Drops rows' }

  it('is the title as a sentence, then the text with the places it points at', () => {
    expect(itemForGitHub({ ...cutOff, references: [route, other] }, names)).toBe(
      'A failure halfway saves a cut-off file.\n\nRows go out with 200 before the query ends [1].\n\n[1] `server/export.ts:20-21`\n[2] Drops rows',
    )
  })

  it('keeps a title that ends in a question mark', () => {
    expect(itemForGitHub(item({ title: 'Is the lock released?', text: 'Maybe not.', references: [] }), names)).toBe(
      'Is the lock released?\n\nMaybe not.',
    )
  })
})

describe('commentPlace', () => {
  const patch = '@@ -15,6 +15,8 @@\n a\n b\n c\n-d\n+e\n+f\n g\n h\n i'
  const linesAt = (at: CodeLines['at'], start: number, end: number): CodeLines => ({ path: 'a.ts', at, start, end })

  it('clips to the hunk the lines touch', () => {
    expect(commentPlace(linesAt('head', 18, 24), patch)).toEqual({
      subject: 'lines',
      side: 'new',
      startSide: 'new',
      start: 18,
      end: 22,
    })
  })

  it('reads base lines on the old side', () => {
    expect(commentPlace(linesAt('base', 16, 17), patch)).toMatchObject({ side: 'old', start: 16, end: 17 })
  })

  it('is the whole file when no changed line is near', () => {
    expect(commentPlace(linesAt('head', 90, 95), patch)).toEqual({ subject: 'file' })
    expect(commentPlace(linesAt('head', 20, 21), null)).toEqual({ subject: 'file' })
  })
})

describe('linesAfter', () => {
  // Old line 2 goes, two come after old line 5, and old line 8 is rewritten.
  const patch = '@@ -1,9 +1,10 @@\n 1\n-2\n 3\n 4\n 5\n+a\n+b\n 6\n 7\n-8\n+c\n 9'
  const changes = [fileChange('a.ts', { patch })]
  const after = (start: number, end: number, path = 'a.ts') => linesAfter({ path, at: 'head', start, end }, changes)

  it('moves with what came and went above them', () => {
    expect(after(1, 1)).toMatchObject({ start: 1, end: 1 })
    expect(after(3, 5)).toMatchObject({ start: 2, end: 4 })
    expect(after(6, 7)).toMatchObject({ start: 7, end: 8 })
    expect(after(20, 22)).toMatchObject({ start: 21, end: 23 })
  })

  it('is their file when any of them went, was rewritten or has new ones in between', () => {
    const theFile = { kind: 'file', path: 'a.ts' }
    expect(after(2, 2)).toEqual(theFile)
    expect(after(5, 6)).toEqual(theFile)
    expect(after(7, 8)).toEqual(theFile)
  })

  it('keeps the lines of a file that stayed the same, and follows a renamed one', () => {
    expect(after(3, 5, 'b.ts')).toEqual({ kind: 'lines', path: 'b.ts', at: 'head', start: 3, end: 5 })

    const inOld = { path: 'old.ts', at: 'head', start: 1, end: 1 } as const
    const renamed = (patch: string | null) => fileChange('new.ts', { previousPath: 'old.ts', status: 'renamed', patch })
    const inNew = { kind: 'lines', path: 'new.ts', at: 'head' }
    expect(linesAfter(inOld, [renamed('@@ -1 +1,2 @@\n+0\n 1')])).toEqual({ ...inNew, start: 2, end: 2 })
    expect(linesAfter(inOld, [renamed(null)])).toEqual({ ...inNew, start: 1, end: 1 })
    expect(linesAfter(inOld, [renamed('@@ -1 +1 @@\n-1\n+0')])).toEqual({ kind: 'file', path: 'new.ts' })
  })
})

const shown = (reference: Reference): ItemReference => ({ ...reference, showHere: true })

describe('itemPlace', () => {
  it('names the first lines, then the first file', () => {
    expect(itemPlace({ references: [file, route, handler] })).toBe('export.ts:20-21')
    expect(itemPlace({ references: [other, file] })).toBe('csv.ts')
    expect(itemPlace({ references: [other] })).toBeNull()
  })

  it('goes by the marked lines, not the first', () => {
    expect(itemPlace({ references: [route, shown(handler)] })).toBe('errors.ts:2 before this PR')
  })
})

describe('commentTarget', () => {
  it('goes by the marked lines, not the first', () => {
    expect(commentTarget({ references: [route, shown(handler)] })).toEqual({ kind: 'lines', lines: shown(handler) })
  })

  it('goes by marked lines rather than an unmarked comment', () => {
    expect(commentTarget({ references: [comment, shown(route)] })).toMatchObject({ kind: 'lines' })
  })

  it('replies if the comment is the marked one', () => {
    expect(commentTarget({ references: [route, shown(comment)] })).toEqual({
      kind: 'reply',
      threadKey: 'o/r#214:t:T1',
    })
  })

  it('prefers a comment, then the first lines, then the first file', () => {
    expect(commentTarget(cutOff)).toEqual({ kind: 'reply', threadKey: 'o/r#214:t:T1' })
    expect(commentTarget({ references: [file, route, handler] })).toMatchObject({ kind: 'lines', lines: route })
    expect(commentTarget({ references: [other, file] })).toEqual({ kind: 'file', path: 'lib/csv.ts' })
  })

  it('is null for an item that only names another item', () => {
    expect(commentTarget({ references: [other] })).toBeNull()
  })
})
