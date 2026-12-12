import { describe, expect, it } from 'vitest'
import type { ConvEvent, PullRequest, ThreadRecord } from '../domain/types'
import type { FileChange } from '../domain/prFiles'
import type { ThreadView } from '../domain/threadView'
import { finding, region, reviewPoint } from '../testing/builders'
import { numberedDiff } from './diff'
import type { Finding } from './findings'
import { findingsFile, prDataFiles, questionFile, verdictsFile, type PrData } from './runFolder'

const file: FileChange = {
  path: 'package-lock.json',
  previousPath: 'old.json',
  status: 'renamed',
  additions: 3,
  deletions: 1,
  blobSha: 'x',
  patch: '@@ -1 +1 @@\n-a\n+b',
}

const message = (login: string, kind: 'user' | 'bot', body: string, minimized = false) =>
  ({ actor: { login, kind }, body, minimized }) as ConvEvent

const thread = (over: Partial<ThreadRecord>, messages: ConvEvent[]): ThreadView =>
  ({
    thread: {
      key: 'o/r#7:t:1',
      kind: 'code',
      isResolved: true,
      isOutdated: false,
      path: 'a.ts',
      lineRange: { start: 4, end: 6 },
      place: { subject: 'lines', side: 'old', startSide: 'old', start: 4, end: 6 },
      ...over,
    },
    messages,
  }) as unknown as ThreadView

const data: PrData = {
  pr: {
    number: 7,
    repo: 'o/r',
    url: 'https://x/7',
    author: { login: 'anna', kind: 'user' },
    isDraft: false,
    baseRef: 'main',
    headRef: 'feat',
    title: 'Add plans',
  } as PullRequest,
  description: 'about',
  stack: [6, 7],
  base: 'bbb',
  head: 'hhh',
  files: [file],
  threads: [
    thread({}, [
      message('me', 'user', 'mine'),
      message('coderabbit', 'bot', 'x'.repeat(2000)),
      message('bob', 'user', 'hidden', true),
      message('bob', 'user', 'hi'),
    ]),
  ],
  viewer: 'Me',
}

describe('prDataFiles', () => {
  const files = prDataFiles(data)
  const json = (name: string): unknown => JSON.parse(files[name] as string)

  it('writes pr.json', () => {
    expect(json('pr.json')).toEqual({
      number: 7,
      repo: 'o/r',
      url: 'https://x/7',
      author: 'anna',
      draft: false,
      baseRef: 'main',
      headRef: 'feat',
      base: 'bbb',
      head: 'hhh',
      title: 'Add plans',
      description: 'about',
      stack: [6, 7],
    })
  })

  it('writes the numbered diff', () => {
    expect(files['diff.txt']).toBe(numberedDiff([file]))
  })

  it('writes files.json with generated files marked', () => {
    expect(json('files.json')).toEqual([
      {
        path: 'package-lock.json',
        previousPath: 'old.json',
        status: 'renamed',
        additions: 3,
        deletions: 1,
        generated: true,
      },
    ])
  })

  it('writes comments.json with kinds of author, without hidden messages and with long bot text cut', () => {
    const [comment] = json('comments.json') as [{ messages: unknown }]

    expect(comment).toMatchObject({
      id: 'o/r#7:t:1',
      kind: 'code',
      path: 'a.ts',
      at: 'base',
      start: 4,
      end: 6,
      resolved: true,
      outdated: false,
    })
    expect(comment.messages).toEqual([
      { author: 'me', authorKind: 'you', body: 'mine' },
      { author: 'coderabbit', authorKind: 'bot', body: 'x'.repeat(1500) },
      { author: 'bob', authorKind: 'person', body: 'hi' },
    ])
  })
})

describe('questionFile', () => {
  const read = (file: Record<string, string>): unknown => JSON.parse(file['question.json'] as string)

  it('names a thread by its id', () => {
    expect(read(questionFile({ kind: 'thread', threadKey: 'k' }))).toEqual({ kind: 'thread', id: 'k' })
  })

  it('names a finding by its key', () => {
    expect(read(questionFile({ kind: 'finding', findingKey: 'f1' }))).toEqual({ kind: 'finding', key: 'f1' })
  })

  it('names a part by its id and title', () => {
    const subject = { kind: 'part', reviewId: 'r1', partId: 'p1', title: 'Moves the CSV helpers' } as const

    expect(read(questionFile(subject))).toEqual({ kind: 'part', id: 'p1', title: 'Moves the CSV helpers' })
  })

  it('names lines by their place', () => {
    const anchor = {
      path: 'a.ts',
      commit: 'h',
      place: { subject: 'lines', side: 'new', startSide: 'new', start: 2, end: 4 },
    } as const

    expect(read(questionFile({ kind: 'lines', anchor }))).toEqual({
      kind: 'lines',
      path: 'a.ts',
      at: 'head',
      start: 2,
      end: 4,
    })
  })
})

describe('findings.json', () => {
  const decided = (decision: Finding['decision']) =>
    finding({
      title: 'A failure halfway saves a cut-off file',
      before: 'b',
      now: 'n',
      howToCheck: 'h',
      decision,
      found: reviewPoint({ at: '2026-12-01T10:00:00Z' }),
      regions: [
        region({ path: 'a.ts', start: 4, end: 6, role: 'r', commit: 'c1' }),
        region({ path: 'b.ts', at: 'base', start: 1, end: 2, role: 's', commit: 'c0', changed: false }),
      ],
    })
  const read = (entries: Parameters<typeof findingsFile>[0]) =>
    JSON.parse(findingsFile(entries)['findings.json'] as string) as Record<string, unknown>[]

  it('has each finding with its regions, and where they are now', () => {
    const [entry] = read([{ finding: decided(null), now: [{ start: 8, end: 10 }, null] }])

    expect(entry).toEqual({
      key: 'f1',
      kind: 'Regression',
      title: 'A failure halfway saves a cut-off file',
      before: 'b',
      now: 'n',
      howToCheck: 'h',
      decision: 'to check',
      reason: null,
      note: null,
      foundAt: '2026-12-01T10:00:00Z',
      regions: [
        { path: 'a.ts', at: 'head', start: 4, end: 6, role: 'r', commit: 'c1' },
        { path: 'b.ts', at: 'base', start: 1, end: 2, role: 's', commit: 'c0' },
      ],
      regionsNow: [{ path: 'a.ts', at: 'head', start: 8, end: 10 }, null],
    })
  })

  it('has no reason or note for an agreed finding', () => {
    const [entry] = read([{ finding: decided({ kind: 'agreed', at: 'T', handoff: null }), now: [null, null] }])

    expect(entry).toMatchObject({ decision: 'agreed', reason: null, note: null })
  })

  it("words a dismissal's reason and keeps its note", () => {
    const [entry] = read([
      {
        finding: decided({ kind: 'dismissed', at: 'T', reason: 'doesnt-matter', note: 'rare' }),
        now: [null, null],
      },
    ])

    expect(entry).toMatchObject({ decision: 'dismissed', reason: "it doesn't matter", note: 'rare' })
  })
})

describe('verdicts.json', () => {
  it('lists the judged threads', () => {
    const judged = [{ thread: 't1', verdict: 'doesnt-hold' as const, reason: 'Guarded.' }]

    expect(JSON.parse(verdictsFile(judged)['verdicts.json'] as string)).toEqual(judged)
  })
})
