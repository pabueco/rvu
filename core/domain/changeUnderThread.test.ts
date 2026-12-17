import { describe, expect, it } from 'vitest'
import {
  changesUnderThread,
  type Compared,
  type LineRegion,
  pushSteps,
  restackOnly,
  RESTACK_REASON,
  stateReason,
  type PushStep,
  type StepVerdict,
} from './changeUnderThread'
import type { FileChange } from './prFiles'
import type { ThreadState } from './threadState'
import type { TimelineItem } from './threadTimeline'
import type { ThreadView } from './threadView'

const PATH = 'src/export.ts'

const file = (patch: string | null, path = PATH, blobSha = `blob:${patch}`): FileChange => ({
  path,
  previousPath: null,
  status: 'modified',
  additions: 1,
  deletions: 1,
  blobSha,
  patch,
})

const compared = (files: FileChange[]): Compared => ({ base: 'base', files })

const step = (key: string): PushStep => ({ key, before: 'old', after: 'new', at: '2026-12-01T10:00:00Z' })

const pushes = (key: string, commit: string | null): TimelineItem => ({
  kind: 'pushes',
  key,
  count: 1,
  forced: 0,
  at: '2026-12-01T10:00:00Z',
  approx: false,
  actor: 'author',
  commit,
})

const hunk = (header: string, ...lines: string[]) => [header, ...lines].join('\n')

describe('pushSteps', () => {
  it("chains the markers from the comment's commit", () => {
    const timeline: TimelineItem[] = [
      {
        kind: 'message',
        key: 'm1',
        counted: true,
        event: { id: 'm1', kind: 'comment', prKey: 'pr', at: '2026-12-01T09:00:00Z', actor: null },
      },
      pushes('pushes:1', 'h2'),
      pushes('pushes:2', null),
      pushes('pushes:3', 'h3'),
    ]

    expect(pushSteps(timeline, 'c1')).toEqual([
      { key: 'pushes:1', before: 'c1', after: 'h2', at: '2026-12-01T10:00:00Z' },
      { key: 'pushes:3', before: 'h2', after: 'h3', at: '2026-12-01T10:00:00Z' },
    ])
  })
})

const added = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `+added ${from + i}`)

/** What one push did to the lines. A head without a patch leaves the file as it is in the base. */
function verdictOf(region: LineRegion, older: string | null, newer: string | null): StepVerdict {
  const head = (patch: string | null) => compared(patch === null ? [] : [file(patch)])
  return changesUnderThread(PATH, region, [{ step: step('p1'), older: head(older), newer: head(newer) }]).get('p1')!
}

describe('changesUnderThread', () => {
  it('a push that rewrote the commented line changed the code here', () => {
    const older = hunk('@@ -10,2 +10,3 @@', ' if (tooMany) {', "+return new Response('Too many exports')", ' }')
    const newer = hunk(
      '@@ -10,2 +10,7 @@',
      ' if (tooMany) {',
      '+return new Response(',
      "+  'Too many exports',",
      '+  { status: 429 },',
      '+)',
      '+// retried by the client',
      ' }',
    )

    const verdicts = changesUnderThread(PATH, { start: 11, end: 11 }, [
      { step: step('p1'), older: compared([file(older)]), newer: compared([file(newer)]) },
    ])

    expect(verdicts.get('p1')).toEqual({
      kind: 'changed',
      hunk: hunk(
        '@@ -11,1 +11,5 @@',
        "-return new Response('Too many exports')",
        '+return new Response(',
        "+  'Too many exports',",
        '+  { status: 429 },',
        '+)',
        '+// retried by the client',
      ),
    })
  })

  it('lines added three below the comment leave it unchanged', () => {
    const older = hunk('@@ -20,2 +20,9 @@', ' props', ...added(21, 28), ' theme')
    const newer = hunk('@@ -20,2 +20,14 @@', ' props', ...added(21, 30), '+offsets 1', '+offsets 2', ' theme')

    expect(verdictOf({ start: 28, end: 28 }, older, newer)).toEqual({ kind: 'unchanged' })
  })

  describe('at the edges of a comment on lines 12 to 13', () => {
    const lines = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`)
    const withLines = (from: number, count: number, ...put: string[]) => lines.toSpliced(from - 1, count, ...put)
    const newFile = (content: string[]) => hunk(`@@ -0,0 +1,${content.length} @@`, ...content.map(l => `+${l}`))

    /** The same edit by a push to lines the PR added, and to lines it had left as they are in the base. */
    const cases = [
      ['the line above removed', withLines(11, 1), '@@ -10,3 +10,2 @@\n line 10\n-line 11\n line 12', 'unchanged'],
      [
        'two lines above removed',
        withLines(10, 2),
        '@@ -9,4 +9,2 @@\n line 9\n-line 10\n-line 11\n line 12',
        'unchanged',
      ],
      ['a line added above', withLines(12, 0, 'x'), '@@ -11,2 +11,3 @@\n line 11\n+x\n line 12', 'unchanged'],
      ['the line below removed', withLines(14, 1), '@@ -13,3 +13,2 @@\n line 13\n-line 14\n line 15', 'unchanged'],
      ['a line added below', withLines(14, 0, 'x'), '@@ -13,2 +13,3 @@\n line 13\n+x\n line 14', 'unchanged'],
      ['a line added between', withLines(13, 0, 'x'), '@@ -12,2 +12,3 @@\n line 12\n+x\n line 13', 'changed'],
      ['the first line removed', withLines(12, 1), '@@ -11,3 +11,2 @@\n line 11\n-line 12\n line 13', 'changed'],
      ['the last line removed', withLines(13, 1), '@@ -12,3 +12,2 @@\n line 12\n-line 13\n line 14', 'changed'],
      [
        'the first line and the one above removed',
        withLines(11, 2),
        '@@ -10,4 +10,2 @@\n line 10\n-line 11\n-line 12\n line 13',
        'changed',
      ],
      [
        'a line rewritten into several',
        withLines(13, 1, 'a', 'b', 'c'),
        '@@ -12,3 +12,5 @@\n line 12\n-line 13\n+a\n+b\n+c\n line 14',
        'changed',
      ],
    ] as const

    it.each(cases)('%s', (_, edited, patchOnBase, kind) => {
      expect(verdictOf({ start: 12, end: 13 }, newFile(lines), newFile(edited)).kind).toBe(kind)
      expect(verdictOf({ start: 12, end: 13 }, null, patchOnBase).kind).toBe(kind)
    })
  })

  it('a line the base rewrote leaves it unchanged, when the push edits elsewhere', () => {
    const older = hunk('@@ -10,4 +10,5 @@', ' line 10', '+new', ' line 11', ' line 12', ' line 13')
    const newer = hunk('@@ -10,4 +10,5 @@', ' line 10', '+new, edited', ' line 11', ' line 12, by the base', ' line 13')

    expect(verdictOf({ start: 13, end: 13 }, older, newer)).toEqual({ kind: 'unchanged' })
  })

  it('edits far from a comment on a new file leave it unchanged', () => {
    const lines = Array.from({ length: 80 }, (_, i) => `line ${i + 1}`)
    const newFile = (content: string[]) => hunk('@@ -0,0 +1,80 @@', ...content.map(l => `+${l}`))
    const edited = lines.map((l, i) => (i === 69 ? 'line 70, edited' : l))

    const verdicts = changesUnderThread(PATH, { start: 5, end: 5 }, [
      { step: step('p1'), older: compared([file(newFile(lines))]), newer: compared([file(newFile(edited))]) },
    ])

    expect(verdicts.get('p1')).toEqual({ kind: 'unchanged' })
  })

  it('a push with no changes of its own is restacked', () => {
    const older = hunk('@@ -10,3 +10,3 @@', ' a', '-b', '+B', ' c')
    const newer = hunk('@@ -14,3 +14,3 @@', ' a, rebased', '-b', '+B', ' c')

    const verdicts = changesUnderThread(PATH, { start: 11, end: 11 }, [
      { step: step('p1'), older: compared([file(older)]), newer: compared([file(newer)]) },
    ])

    expect(verdicts.get('p1')).toEqual({ kind: 'restacked' })
  })

  it('the lines move with earlier insertions', () => {
    const first = hunk('@@ -1,3 +1,4 @@', ' a', '+new', ' b', ' c')
    const inserted = Array.from({ length: 10 }, (_, i) => `+inserted ${i + 1}`)
    const second = hunk('@@ -1,3 +1,14 @@', ...inserted, ' a', '+new', ' b', ' c')
    // Base line 29 is head line 40 once the ten lines are in.
    const third = [second, hunk('@@ -28,3 +39,3 @@', ' p', '-q', '+Q', ' r')].join('\n')

    const verdicts = changesUnderThread(PATH, { start: 30, end: 30 }, [
      { step: step('p1'), older: compared([file(first)]), newer: compared([file(second)]) },
      { step: step('p2'), older: compared([file(second)]), newer: compared([file(third)]) },
    ])

    expect(verdicts.get('p1')).toEqual({ kind: 'unchanged' })
    expect(verdicts.get('p2')).toEqual({ kind: 'changed', hunk: hunk('@@ -40,1 +40,1 @@', '-q', '+Q') })
  })

  it('a comment on added code follows its rewrite to the next push', () => {
    const lines = Array.from({ length: 50 }, (_, i) => `line ${i + 1}`)
    const newFile = (content: string[]) => hunk(`@@ -0,0 +1,${content.length} @@`, ...content.map(l => `+${l}`))
    const inserted = Array.from({ length: 6 }, (_, i) => `inserted ${i + 1}`)
    const rewritten = (line42: string) => [...lines.slice(0, 41), ...inserted, line42, ...lines.slice(42)]

    const first = newFile(lines)
    const second = newFile(rewritten('line 42, rewritten'))
    const third = newFile(rewritten('line 42, rewritten again'))

    const verdicts = changesUnderThread(PATH, { start: 42, end: 42 }, [
      { step: step('p1'), older: compared([file(first)]), newer: compared([file(second)]) },
      { step: step('p2'), older: compared([file(second)]), newer: compared([file(third)]) },
    ])

    expect(verdicts.get('p1')?.kind).toBe('changed')
    expect(verdicts.get('p2')).toEqual({
      kind: 'changed',
      hunk: hunk('@@ -48,1 +48,1 @@', '-line 42, rewritten', '+line 42, rewritten again'),
    })
  })

  it('a comment on context moves with lines inserted between it and the changes above', () => {
    const first = hunk('@@ -1,3 +1,4 @@', ' a', '+new', ' b', ' c')
    const inserted = Array.from({ length: 10 }, (_, i) => `+inserted ${i + 1}`)
    const second = [first, hunk('@@ -9,2 +10,12 @@', ' p9', ...inserted, ' p10')].join('\n')
    // Base line 29 is head line 40 once the ten lines are in.
    const third = [second, hunk('@@ -28,3 +39,3 @@', ' p', '-q', '+Q', ' r')].join('\n')

    const verdicts = changesUnderThread(PATH, { start: 30, end: 30 }, [
      { step: step('p1'), older: compared([file(first)]), newer: compared([file(second)]) },
      { step: step('p2'), older: compared([file(second)]), newer: compared([file(third)]) },
    ])

    expect(verdicts.get('p1')).toEqual({ kind: 'unchanged' })
    expect(verdicts.get('p2')).toEqual({ kind: 'changed', hunk: hunk('@@ -40,1 +40,1 @@', '-q', '+Q') })
  })

  it('a comment on a line that replaced a base line follows its rewrite to the next push', () => {
    const inserted = Array.from({ length: 6 }, (_, i) => `+inserted ${i + 1}`)
    const first = hunk('@@ -41,3 +41,3 @@', ' p41', '-base 42', '+pr 42', ' p43')
    const second = hunk('@@ -41,3 +41,9 @@', ' p41', '-base 42', ...inserted, '+pr 42, rewritten', ' p43')
    const third = hunk('@@ -41,3 +41,9 @@', ' p41', '-base 42', ...inserted, '+pr 42, rewritten again', ' p43')

    const verdicts = changesUnderThread(PATH, { start: 42, end: 42 }, [
      { step: step('p1'), older: compared([file(first)]), newer: compared([file(second)]) },
      { step: step('p2'), older: compared([file(second)]), newer: compared([file(third)]) },
    ])

    expect(verdicts.get('p1')?.kind).toBe('changed')
    expect(verdicts.get('p2')).toEqual({
      kind: 'changed',
      hunk: hunk('@@ -48,1 +48,1 @@', '-pr 42, rewritten', '+pr 42, rewritten again'),
    })
  })

  it('a comment on a line rewritten into several follows all of them', () => {
    const rewritten = (last: string) => ['+part 1', '+part 2', '+part 3', '+part 4', `+${last}`]
    const first = hunk('@@ -41,3 +41,3 @@', ' p41', '-base 42', '+pr 42', ' p43')
    const second = hunk('@@ -41,3 +41,7 @@', ' p41', '-base 42', ...rewritten('part 5'), ' p43')
    const third = hunk('@@ -41,3 +41,7 @@', ' p41', '-base 42', ...rewritten('part 5, edited'), ' p43')

    const verdicts = changesUnderThread(PATH, { start: 42, end: 42 }, [
      { step: step('p1'), older: compared([file(first)]), newer: compared([file(second)]) },
      { step: step('p2'), older: compared([file(second)]), newer: compared([file(third)]) },
    ])

    expect(verdicts.get('p1')?.kind).toBe('changed')
    expect(verdicts.get('p2')).toEqual({
      kind: 'changed',
      hunk: hunk('@@ -46,1 +46,1 @@', '-part 5', '+part 5, edited'),
    })
  })

  it('a missing patch is unknown', () => {
    const patch = hunk('@@ -10,3 +10,3 @@', ' a', '-b', '+B', ' c')
    const huge = (text: string) => hunk('@@ -0,0 +1,2001 @@', ...Array.from({ length: 2001 }, () => `+${text}`))

    const verdicts = changesUnderThread(PATH, { start: 11, end: 11 }, [
      { step: step('no patch'), older: compared([file(patch)]), newer: compared([file(null)]) },
      { step: step('too big'), older: compared([file(huge('a'))]), newer: compared([file(huge('b'))]) },
    ])

    expect(verdicts.get('no patch')).toEqual({ kind: 'unknown' })
    expect(verdicts.get('too big')).toEqual({ kind: 'unknown' })
  })

  it('a line the author stops deleting shows as added back', () => {
    const older = hunk('@@ -10,3 +10,2 @@', ' a', '-x', ' c')

    expect(verdictOf({ start: 10, end: 11 }, older, null)).toEqual({
      kind: 'changed',
      hunk: hunk('@@ -10,0 +11,1 @@', '+x'),
    })
  })

  it('a line the author stops deleting directly above leaves it unchanged', () => {
    const older = hunk('@@ -10,3 +10,2 @@', ' a', '-x', ' c')

    expect(verdictOf({ start: 11, end: 11 }, older, null)).toEqual({ kind: 'unchanged' })
  })
})

describe('restackOnly', () => {
  const unchanged: StepVerdict = { kind: 'unchanged' }
  const restacked: StepVerdict = { kind: 'restacked' }
  const changed: StepVerdict = { kind: 'changed', hunk: '@@' }

  it('holds when every push left the code alone and one restacked', () => {
    expect(restackOnly([unchanged, restacked])).toBe(true)
  })

  it('fails when a push changed the code', () => {
    expect(restackOnly([restacked, changed])).toBe(false)
  })

  it('fails without pushes, or without a restack', () => {
    expect(restackOnly([])).toBe(false)
    expect(restackOnly([unchanged])).toBe(false)
  })
})

describe('stateReason', () => {
  const view = (state: ThreadState, isOutdated: boolean) =>
    ({ state, reason: 'because', thread: { isOutdated } }) as Pick<ThreadView, 'state' | 'reason' | 'thread'>
  const restacked: StepVerdict[] = [{ kind: 'restacked' }]

  it('names the restack for an outdated Addressed? thread', () => {
    expect(stateReason(view('addressed', true), restacked)).toBe(RESTACK_REASON)
  })

  it('keeps the thread’s reason otherwise', () => {
    expect(stateReason(view('addressed', false), restacked)).toBe('because')
    expect(stateReason(view('needs_you', true), restacked)).toBe('because')
    expect(stateReason(view('addressed', true), [{ kind: 'changed', hunk: '@@' }])).toBe('because')
  })
})
