import { describe, expect, it } from 'vitest'
import { item } from '../testing/builders'
import { commentTarget, itemForAgent, itemForGitHub, itemPlace } from './itemText'
import type { CodeLines, ItemReference, LinesCode, Reference } from './references'
import type { AgentResponse, ResponseKind } from './reports'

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

  it('gives its responses after its references, with theirs', () => {
    const said = (kind: ResponseKind, note: string, references: Reference[] = []): AgentResponse => ({
      agent: { id: 'codex', name: 'Codex' },
      kind,
      note,
      references,
      code: null,
      runId: 'run-2',
      at: '',
    })
    const lines: Reference = { kind: 'lines', path: 'a.ts', at: 'head', start: 3, end: 3 }
    const responded = item({
      answer: { kind: 'agree', note: 'Only for v2.', at: '' },
      responses: [said('disagree', 'Still drops rows', [lines])],
    })
    const finished = item({ responses: [said('done', 'Fixed')] })

    expect(itemForAgent(responded, { number: 1 }, () => null)).toMatch(
      /`server\/export.ts:20`\n\nCodex disagrees: Still drops rows\n\[1\] `a.ts:3`\n\nThe developer's note: Only for v2\.$/,
    )
    expect(itemForAgent(finished, { number: 1 }, () => null)).toMatch(/\n\nCodex says it’s done: Fixed$/)
  })

  it("leaves out labels when there are none, and code that can't be read", () => {
    const done = item()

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
