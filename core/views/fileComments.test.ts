import { describe, expect, it } from 'vitest'
import type { ConvEvent, PendingReviewComment, PullSnapshot, ThreadRecord } from '../domain/types'
import { groupByFile, pendingFileComments, reviewFileComments, type FileComment } from './fileComments'

const thread = (id: string, extra: Partial<ThreadRecord> = {}): ThreadRecord => ({
  key: `p:t:${id}`,
  prKey: 'p',
  kind: 'code',
  remoteId: id,
  isResolved: false,
  isOutdated: false,
  path: 'a.ts',
  lineRange: { start: 1, end: 1 },
  diffHunk: null,
  can: { reply: true, resolve: true, unresolve: false },
  url: `t-${id}`,
  ...extra,
})

const comment = (id: string, threadId: string, extra: Partial<ConvEvent> = {}): ConvEvent => ({
  id,
  kind: 'comment',
  prKey: 'p',
  threadKey: `p:t:${threadId}`,
  at: id,
  actor: null,
  body: id,
  url: `u-${id}`,
  ...extra,
})

const snap = (threads: ThreadRecord[], events: ConvEvent[]) => ({ threads, events }) as PullSnapshot

describe('reviewFileComments', () => {
  it('picks the comments of the given reviews', () => {
    const s = snap(
      [thread('1'), thread('2')],
      [
        comment('c1', '1', { reviewId: 'R1' }),
        comment('c2', '2', { reviewId: 'R2' }),
        comment('c3', '2', { reviewId: 'R3' }),
      ],
    )
    expect(reviewFileComments(s, ['R1', 'R2']).map(c => c.id)).toEqual(['c1', 'c2'])
  })

  it('takes the place from its thread', () => {
    const s = snap(
      [
        thread('1', { path: 'src/a.ts', lineRange: { start: 3, end: 5 }, isOutdated: true }),
        thread('2', { lineRange: null }),
      ],
      [comment('c1', '1', { reviewId: 'R1' }), comment('c2', '2', { reviewId: 'R1' })],
    )
    const [onLines, onFile] = reviewFileComments(s, ['R1'])
    expect(onLines).toEqual({
      id: 'c1',
      threadKey: 'p:t:1',
      path: 'src/a.ts',
      lines: { start: 3, end: 5 },
      preview: 'c1',
      reply: false,
      outdated: true,
      url: 'u-c1',
    })
    expect(onFile).toMatchObject({ lines: null, outdated: false })
  })

  it('previews the body as plain text', () => {
    const s = snap([thread('1')], [comment('c1', '1', { reviewId: 'R1', body: '**Rename** this' })])
    expect(reviewFileComments(s, ['R1'])[0]!.preview).toBe('Rename this')
  })

  it('marks a comment that answers an earlier one as a reply', () => {
    const s = snap(
      [thread('1'), thread('2')],
      [
        comment('c1', '1', { reviewId: 'R1', at: '2' }),
        comment('c0', '1', { at: '1' }),
        comment('c2', '2', { reviewId: 'R1', at: '3' }),
      ],
    )
    expect(reviewFileComments(s, ['R1']).map(c => [c.id, c.reply])).toEqual([
      ['c1', true],
      ['c2', false],
    ])
  })

  it('lists minimized comments too', () => {
    const s = snap([thread('1')], [comment('c1', '1', { reviewId: 'R1', minimized: true })])
    expect(reviewFileComments(s, ['R1']).map(c => c.id)).toEqual(['c1'])
  })

  it('skips a comment whose thread is missing', () => {
    expect(reviewFileComments(snap([], [comment('c1', '9', { reviewId: 'R1' })]), ['R1'])).toEqual([])
  })

  it('finds nothing for comments not linked to a review yet', () => {
    expect(reviewFileComments(snap([thread('1')], [comment('c1', '1')]), ['R1'])).toEqual([])
  })
})

describe('pendingFileComments', () => {
  const pending = (id: string, extra: Partial<PendingReviewComment> = {}): PendingReviewComment => ({
    id,
    threadKey: null,
    path: 'b.ts',
    line: null,
    body: 'Odd',
    bodyHtml: '',
    url: `u-${id}`,
    ...extra,
  })

  it('takes lines from the place, else the line', () => {
    const comments = pendingFileComments([
      pending('range', { line: 5, place: { subject: 'lines', side: 'new', startSide: 'new', start: 3, end: 5 } }),
      pending('line', { line: 7 }),
      pending('file', { place: { subject: 'file' } }),
      pending('none'),
    ])
    expect(comments.map(c => c.lines)).toEqual([{ start: 3, end: 5 }, { start: 7, end: 7 }, null, null])
  })

  it('marks one on an existing thread as a reply', () => {
    const [onThread, starting] = pendingFileComments([pending('a', { threadKey: 'p:t:1' }), pending('b')])
    expect(onThread).toMatchObject({ reply: true, outdated: false, threadKey: 'p:t:1', preview: 'Odd', url: 'u-a' })
    expect(starting).toMatchObject({ reply: false, threadKey: null })
  })
})

describe('groupByFile', () => {
  const at = (id: string, path: string, start: number | null): FileComment => ({
    id,
    threadKey: null,
    path,
    lines: start === null ? null : { start, end: start },
    preview: '',
    reply: false,
    outdated: false,
    url: '',
  })

  it('groups by file in path order, then by line, whole-file comments first', () => {
    const groups = groupByFile([
      at('b9', 'b/c.ts', 9),
      at('a9', 'a.ts', 9),
      at('aFile', 'a.ts', null),
      at('a2', 'a.ts', 2),
      at('a2b', 'a.ts', 2),
    ])
    expect(groups.map(g => [g.path, g.comments.map(c => c.id)])).toEqual([
      ['a.ts', ['aFile', 'a2', 'a2b', 'a9']],
      ['b/c.ts', ['b9']],
    ])
  })
})
