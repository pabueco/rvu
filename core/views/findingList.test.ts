import { describe, expect, it } from 'vitest'
import type { Addressed, Finding, FindingDraft } from '../agents/findings'
import { newReview, type Review } from '../agents/review'
import type { ThreadView } from '../domain/threadView'
import { codeThread, finding, pr } from '../testing/builders'
import {
  decisionLine,
  findingOrder,
  findingSections,
  foundLine,
  notCoveredLine,
  nothingFoundLine,
  raisedTooLine,
  replyPlace,
  reviewLine,
  rowDetail,
  rowMark,
  threadName,
} from './findingList'

const PATH = 'server/export.ts'
const AT = '2026-12-12T10:00:00Z'

const addressed: Addressed = {
  by: { reviewId: 'r2', typeName: 'Thorough', base: 'b1', head: '9be012a0000', own: false, at: AT },
  note: 'Fixed.',
  regions: [],
}

const agreed = (draft: FindingDraft | null) => finding({ decision: { kind: 'agreed', at: AT, draft } })

const comment: FindingDraft = { kind: 'comment', draftKey: 'd1' }
const reply: FindingDraft = { kind: 'reply', threadKey: 't1' }

const dismissed = (over: Partial<Finding> = {}) =>
  finding({ decision: { kind: 'dismissed', at: AT, reason: 'wrong', note: '' }, ...over })

describe('rowDetail', () => {
  it('names the first region to check', () => {
    expect(rowDetail(finding(), false, null)).toBe('server/export.ts:20')
  })

  it('says where an agreed one went', () => {
    expect(rowDetail(agreed(comment), true, null)).toBe('Draft comment · server/export.ts:20')
    expect(rowDetail(agreed(comment), false, null)).toBe('Agreed · server/export.ts:20')
    expect(rowDetail(agreed(reply), true, null)).toBe('Draft reply · server/export.ts:20')
    expect(rowDetail(agreed(reply), false, null)).toBe('Agreed · server/export.ts:20')
    expect(rowDetail(agreed(null), false, null)).toBe('Agreed · server/export.ts:20')
  })

  it('says where a reply went: the thread’s lines, or the main conversation', () => {
    const onCode = codeThread(pr(1), 'r', { path: 'server/csv.ts', lineRange: { start: 4, end: 6 } })
    const summary = { ...codeThread(pr(1), 's'), kind: 'review_summary' as const, path: null, lineRange: null }

    expect(rowDetail(agreed(reply), true, onCode)).toBe('Draft reply · server/csv.ts:4')
    expect(rowDetail(agreed(reply), false, summary)).toBe('Agreed · main conversation')
    expect(rowDetail(agreed(comment), true, summary)).toBe('Draft comment · server/export.ts:20')
    expect(rowDetail(finding(), false, summary)).toBe('server/export.ts:20')
  })

  it('gives a dismissed one its reason', () => {
    expect(rowDetail(dismissed(), false, null)).toBe('It’s wrong · server/export.ts:20')
    expect(rowDetail(finding({ decision: { kind: 'dismissed', at: AT, reason: null, note: '' } }), false, null)).toBe(
      'Dismissed · server/export.ts:20',
    )
  })

  it('says at which head it was addressed', () => {
    expect(rowDetail(finding({ addressed }), false, null)).toBe('Addressed at 9be012a · server/export.ts:20')
  })
})

describe('decisionLine', () => {
  it('says where a decided finding went and what later reviews do with it', () => {
    expect(decisionLine(agreed(null))).toBe('Agreed. Later reviews tell you when it’s fixed.')
    expect(decisionLine(agreed(comment))).toBe('Agreed. Later reviews tell you when it’s fixed.')
    expect(decisionLine(dismissed())).toBe('Moved to Dismissed. Later reviews won’t raise it again.')
  })

  it('has nothing to say while it is to check or addressed', () => {
    expect(decisionLine(finding())).toBeNull()
    expect(decisionLine(agreed(null))).not.toBeNull()
    expect(decisionLine({ ...agreed(null), addressed })).toBeNull()
  })
})

describe('foundLine', () => {
  it('says where the review found it', () => {
    expect(foundLine(finding({ found: { ...finding().found, head: '4f2a1c9e000' } }))).toBe('Found at 4f2a1c9')
    expect(foundLine(finding({ found: { ...finding().found, own: true } }))).toBe('Found in your checkout')
  })
})

const view = (
  key: string,
  author: string,
  over: { path?: string; start?: number; end?: number; messages?: { login: string; at: string }[] } = {},
) =>
  ({
    thread: {
      key,
      kind: 'code',
      path: over.path ?? PATH,
      place: { subject: 'lines', side: 'new', startSide: 'new', start: over.start ?? 21, end: over.end ?? 21 },
    },
    messages: (over.messages ?? [{ login: author, at: AT }]).map(({ login, at }) => ({
      actor: { login, kind: 'user' },
      at,
    })),
  }) as unknown as ThreadView

describe('raisedTooLine and threadName', () => {
  it('name the thread by its author', () => {
    expect(raisedTooLine(view('t1', 'coderabbit'), 'me')).toBe('coderabbit raised this too')
    expect(threadName(view('t1', 'coderabbit'), 'me')).toBe('coderabbit’s thread')
  })

  it('say "you" for the viewer’s own thread', () => {
    expect(raisedTooLine(view('t1', 'Me'), 'me')).toBe('You raised this too')
    expect(threadName(view('t1', 'Me'), 'me')).toBe('your thread')
  })

  it('name the author while the viewer isn’t known', () => {
    expect(raisedTooLine(view('t1', 'me'), null)).toBe('me raised this too')
  })
})

describe('replyPlace', () => {
  it('names a code thread’s file and first line', () => {
    expect(replyPlace(codeThread(pr(1), 'r', { path: 'server/csv.ts', lineRange: { start: 4, end: 6 } }))).toBe(
      'server/csv.ts:4',
    )
    expect(replyPlace(codeThread(pr(1), 'r', { path: 'server/csv.ts', lineRange: null }))).toBe('server/csv.ts')
  })

  it('says the main conversation for a review summary or the main thread', () => {
    const thread = codeThread(pr(1), 's', { path: null, lineRange: null })

    expect(replyPlace({ ...thread, kind: 'review_summary' })).toBe('main conversation')
    expect(replyPlace({ ...thread, kind: 'main' })).toBe('main conversation')
  })
})

describe('findingSections and findingOrder', () => {
  const toCheck = finding({ key: 'f1', order: 1, severity: 'low' })
  const urgent = finding({ key: 'f2', order: 2, severity: 'high' })
  const agreedOne = { ...agreed(null), key: 'f3', order: 3 }
  const addressedOne = finding({ key: 'f4', order: 4, addressed })
  const all = [addressedOne, agreedOne, toCheck, urgent]

  it('gives the sections that have findings in order, each sorted', () => {
    expect(findingSections(all).map(({ section, findings }) => [section, findings.map(f => f.key)])).toEqual([
      ['to-check', ['f2', 'f1']],
      ['agreed', ['f3']],
      ['addressed', ['f4']],
    ])
  })

  it('steps through to check, then agreed, leaving out folded sections', () => {
    expect(findingOrder(all, () => false).map(f => f.key)).toEqual(['f2', 'f1', 'f3', 'f4'])
    expect(findingOrder(all, section => section === 'addressed').map(f => f.key)).toEqual(['f2', 'f1', 'f3'])
  })
})

describe('rowMark', () => {
  it('marks a decided finding, and a draft as the viewer’s unsent writing', () => {
    expect(rowMark(finding(), false)).toBeNull()
    expect(rowMark(agreed(null), false)).toBe('agreed')
    expect(rowMark(agreed(comment), true)).toBe('draft')
    expect(rowMark(agreed(reply), true)).toBe('draft')
    expect(rowMark(agreed(comment), false)).toBe('agreed')
    expect(rowMark(dismissed(), false)).toBe('dismissed')
    expect(rowMark(finding({ addressed }), false)).toBe('addressed')
  })
})

const NOW = Date.parse('2026-12-12T10:12:00Z')

const review = (over: Partial<Review> = {}): Review => ({
  ...newReview({
    id: 'r1',
    prKey: 'o/r#214',
    typeId: 't',
    typeName: 'Thorough',
    scope: 'findings',
    agentId: 'a',
    runId: 'run1',
    sessionId: 's',
    worktree: '/w',
    own: false,
    base: 'b1',
    head: '4f2a1c90000',
    startedAt: '2026-12-12T09:58:00Z',
  }),
  ...over,
})

describe('reviewLine', () => {
  it('says how long a running review has been going, in whole minutes', () => {
    expect(reviewLine(review(), NOW)).toBe('Agent is reviewing · 14m')
    expect(reviewLine(review({ startedAt: '2026-12-12T10:11:30Z' }), NOW)).toBe('Agent is reviewing · <1m')
    expect(reviewLine(review({ startedAt: '2026-12-12T10:10:59Z' }), NOW)).toBe('Agent is reviewing · 1m')
    expect(reviewLine(review({ startedAt: '2026-12-12T08:47:00Z' }), NOW)).toBe('Agent is reviewing · 85m')
  })

  it('names what a done review read, and when it ended', () => {
    const done = review({ status: 'done', endedAt: AT })

    expect(reviewLine(done, NOW)).toBe('Thorough · 4f2a1c9 · 12m ago')
    expect(reviewLine({ ...done, own: true }, NOW)).toBe('Thorough · your checkout · 12m ago')
  })

  it('says how one ended without finishing', () => {
    expect(reviewLine(review({ status: 'failed', endedAt: AT }), NOW)).toBe('Thorough · stopped without finishing')
    expect(reviewLine(review({ status: 'stopped', endedAt: AT }), NOW)).toBe('Thorough · stopped')
    expect(reviewLine(review({ status: 'interrupted' }), NOW)).toBe('Thorough · interrupted')
  })
})

describe('notCoveredLine', () => {
  const finished = (startedAt: string, notCovered: string) =>
    review({ status: 'done', startedAt, finished: { summary: 's', notCovered } })

  it('says what the newest finished review didn’t cover', () => {
    const older = finished('2026-12-12T09:00:00Z', 'the docs.')
    const newer = finished('2026-12-12T10:00:00Z', 'admin/report.ts, which uses these helpers but isn’t in this PR.')
    const failedSince = review({ status: 'failed', startedAt: '2026-12-12T11:00:00Z' })

    expect(notCoveredLine([newer, older, failedSince])).toBe(
      'Didn’t cover admin/report.ts, which uses these helpers but isn’t in this PR.',
    )
  })

  it('is null when it covered everything, or none finished', () => {
    expect(notCoveredLine([finished('2026-12-12T10:00:00Z', '')])).toBeNull()
    expect(notCoveredLine([review({ status: 'failed' })])).toBeNull()
  })
})

describe('nothingFoundLine', () => {
  const finished = (startedAt: string, summary: string) =>
    review({ status: 'done', startedAt, finished: { summary, notCovered: '' } })

  it('gives the newest finished review’s summary when the PR has no findings', () => {
    const older = finished('2026-12-12T09:00:00Z', 'Old news.')
    const newer = finished('2026-12-12T10:00:00Z', 'The export streams cleanly; nothing to flag.')
    const runningSince = review({ startedAt: '2026-12-12T11:00:00Z' })

    expect(nothingFoundLine([older, newer, runningSince], [])).toBe('The export streams cleanly; nothing to flag.')
  })

  it('is null when there are findings, an empty summary, or no finished review', () => {
    const done = finished('2026-12-12T10:00:00Z', 'Nothing to flag.')

    expect(nothingFoundLine([done], [finding()])).toBeNull()
    expect(nothingFoundLine([finished('2026-12-12T10:00:00Z', '  ')], [])).toBeNull()
    expect(nothingFoundLine([review({ status: 'failed' })], [])).toBeNull()
  })
})
