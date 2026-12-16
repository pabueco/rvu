import { describe, expect, it } from 'vitest'
import type { ConvEvent, ThreadRecord } from '../domain/types'
import type { ThreadView } from '../domain/threadView'
import { finding, region, reviewPoint } from '../testing/builders'
import type { Finding } from './findings'
import { commentsText, findingsFile } from './runFolder'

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

describe('commentsText', () => {
  it('has kinds of author, no hidden messages and long bot text cut', () => {
    const threads = [
      thread({}, [
        message('me', 'user', 'mine'),
        message('coderabbit', 'bot', 'x'.repeat(2000)),
        message('bob', 'user', 'hidden', true),
        message('bob', 'user', 'hi'),
      ]),
    ]
    const [comment] = JSON.parse(commentsText(threads, 'Me')) as [{ messages: unknown }]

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

  it('has each finding with its regions, at the commit they were found at', () => {
    const [entry] = read([decided(null)])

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
    })
  })

  it('has no reason or note for an agreed finding', () => {
    const [entry] = read([decided({ kind: 'agreed', at: 'T', draft: null })])

    expect(entry).toMatchObject({ decision: 'agreed', reason: null, note: null })
  })

  it("words a dismissal's reason and keeps its note", () => {
    const [entry] = read([decided({ kind: 'dismissed', at: 'T', reason: 'doesnt-matter', note: 'rare' })])

    expect(entry).toMatchObject({ decision: 'dismissed', reason: "it doesn't matter", note: 'rare' })
  })
})
