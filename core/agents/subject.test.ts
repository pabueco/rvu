import { describe, expect, it } from 'vitest'
import type { ThreadView } from '../domain/threadView'
import type { ThreadRecord } from '../domain/types'
import { subjectLabel, subjectPlace } from './subject'

const record = (over: Partial<ThreadRecord>): ThreadRecord => ({
  key: 'o/r#1:t:1',
  prKey: 'o/r#1',
  kind: 'code',
  remoteId: null,
  isResolved: false,
  isOutdated: false,
  path: 'server/plans.ts',
  lineRange: { start: 12, end: 14 },
  diffHunk: null,
  can: { reply: true, resolve: true, unresolve: true },
  url: '',
  ...over,
})
const view = (thread: ThreadRecord, author: string) =>
  ({ thread, messages: [{ actor: { login: author, kind: 'user' } }] }) as unknown as ThreadView

const anchor = {
  path: 'server/stream.ts',
  commit: 'h',
  place: { subject: 'lines', side: 'new', startSide: 'new', start: 2, end: 4 },
} as const

describe('subject', () => {
  it('names a code thread by its file and first line', () => {
    const thread = record({})
    const subject = { kind: 'thread', threadKey: thread.key } as const

    expect(subjectPlace(subject, thread)).toBe('plans.ts:12')
    expect(subjectLabel(subject, view(thread, 'coderabbit'))).toBe("coderabbit's thread · plans.ts:12")
  })

  it('names lines by their file and first line', () => {
    const subject = { kind: 'lines', anchor } as const

    expect(subjectPlace(subject, null)).toBe('stream.ts:2')
    expect(subjectLabel(subject, null)).toBe('lines stream.ts:2')
  })

  it('has no place for a finding, and calls it a finding', () => {
    const subject = { kind: 'finding', findingKey: 'f1' } as const

    expect(subjectPlace(subject, null)).toBeNull()
    expect(subjectLabel(subject, null)).toBe('a finding')
  })

  it('has no place for an item, and names it by its key', () => {
    const subject = { kind: 'item', itemKey: 'i1' } as const

    expect(subjectPlace(subject, null)).toBeNull()
    expect(subjectLabel(subject, null)).toBe('item i1')
  })

  it('names a part by its title, with no place', () => {
    const subject = { kind: 'part', reviewId: 'r1', partId: 'p1', title: 'Moves the CSV helpers' } as const

    expect(subjectPlace(subject, null)).toBeNull()
    expect(subjectLabel(subject, null)).toBe('part: Moves the CSV helpers')
  })

  it('has no place for a thread not on code', () => {
    const thread = record({ kind: 'main', path: null, lineRange: null })
    const subject = { kind: 'thread', threadKey: thread.key } as const

    expect(subjectPlace(subject, thread)).toBeNull()
    expect(subjectLabel(subject, view(thread, 'anna'))).toBe("anna's thread")
  })
})
