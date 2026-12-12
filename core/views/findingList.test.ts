import { describe, expect, it } from 'vitest'
import type { Finding, Handoff, StatusEntry, StatusEvent } from '../agents/findings'
import { newReview, type Review } from '../agents/review'
import type { ThreadView } from '../domain/threadView'
import type { CommentPlace } from '../domain/types'
import { codeThread, finding, pr } from '../testing/builders'
import {
  addressedBy,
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
  statusLine,
  threadName,
  viewerCommentedOn,
  viewerRepliedIn,
} from './findingList'

const PATH = 'server/export.ts'
const AT = '2026-12-12T10:00:00Z'

const entry = (event: StatusEvent): StatusEntry => ({
  reviewId: 'r2',
  typeName: 'Thorough',
  base: 'b1',
  head: '9be012a0000',
  own: false,
  at: AT,
  event,
  note: null,
  regions: [],
})

const agreed = (handoff: Handoff | null) => finding({ decision: { kind: 'agreed', at: AT, handoff } })

const place: CommentPlace = { subject: 'lines', side: 'new', startSide: 'new', start: 20, end: 22 }
const comment: Handoff = { kind: 'comment', draftKey: 'd1', path: PATH, place }
const reply: Handoff = { kind: 'reply', threadKey: 't1' }

const dismissed = (over: Partial<Finding> = {}) =>
  finding({ decision: { kind: 'dismissed', at: AT, reason: 'wrong', note: '' }, ...over })

describe('rowDetail', () => {
  it('names the first region to check', () => {
    expect(rowDetail(finding(), 'none', null)).toBe('server/export.ts:20')
  })

  it('says where an agreed one went', () => {
    expect(rowDetail(agreed(comment), 'draft', null)).toBe('Draft comment · server/export.ts:20')
    expect(rowDetail(agreed(comment), 'sent', null)).toBe('You commented · server/export.ts:20')
    expect(rowDetail(agreed(comment), 'none', null)).toBe('Agreed · server/export.ts:20')
    expect(rowDetail(agreed(reply), 'draft', null)).toBe('Draft reply · server/export.ts:20')
    expect(rowDetail(agreed(reply), 'sent', null)).toBe('You replied · server/export.ts:20')
    expect(rowDetail(agreed(null), 'none', null)).toBe('Agreed · server/export.ts:20')
  })

  it('says where a reply went: the thread’s lines, or the main conversation', () => {
    const onCode = codeThread(pr(1), 'r', { path: 'server/csv.ts', lineRange: { start: 4, end: 6 } })
    const summary = { ...codeThread(pr(1), 's'), kind: 'review_summary' as const, path: null, lineRange: null }

    expect(rowDetail(agreed(reply), 'draft', onCode)).toBe('Draft reply · server/csv.ts:4')
    expect(rowDetail(agreed(reply), 'sent', summary)).toBe('You replied · main conversation')
    expect(rowDetail(agreed(comment), 'draft', summary)).toBe('Draft comment · server/export.ts:20')
    expect(rowDetail(finding(), 'none', summary)).toBe('server/export.ts:20')
  })

  it('gives a dismissed one its reason, and says when it was seen again', () => {
    expect(rowDetail(dismissed(), 'none', null)).toBe('It’s wrong · server/export.ts:20')
    expect(rowDetail(finding({ decision: { kind: 'dismissed', at: AT, reason: null, note: '' } }), 'none', null)).toBe(
      'Dismissed · server/export.ts:20',
    )
    expect(rowDetail(dismissed({ history: [entry('seen-again')] }), 'none', null)).toBe(
      'It’s wrong · seen again · server/export.ts:20',
    )
  })

  it('says at which head it was addressed or went away', () => {
    expect(rowDetail(finding({ history: [entry('addressed')] }), 'none', null)).toBe(
      'Addressed at 9be012a · server/export.ts:20',
    )
    expect(rowDetail(finding({ history: [entry('gone')] }), 'none', null)).toBe('Gone at 9be012a · server/export.ts:20')
  })

  it('says when one came back worse', () => {
    expect(rowDetail(finding({ history: [entry('worse')] }), 'none', null)).toBe(
      'Worse since you dismissed it · server/export.ts:20',
    )
  })
})

describe('decisionLine', () => {
  it('says where a decided finding went and what later reviews do with it', () => {
    expect(decisionLine(agreed(null), 'none')).toBe('Agreed. Later reviews tell you when it’s fixed.')
    expect(decisionLine(agreed(comment), 'draft')).toBe('Agreed. Later reviews tell you when it’s fixed.')
    expect(decisionLine(agreed(comment), 'sent')).toBe(
      'Agreed, and you commented. Later reviews tell you when it’s fixed.',
    )
    expect(decisionLine(agreed(reply), 'sent')).toBe('Agreed, and you replied. Later reviews tell you when it’s fixed.')
    expect(decisionLine(agreed({ kind: 'terminal', herdr: false }), 'none')).toBe(
      'Agreed. Copied, paste in your terminal to continue the review there.',
    )
    expect(decisionLine(agreed({ kind: 'terminal', herdr: true }), 'none')).toBe('Agreed. Opened in Herdr.')
    expect(decisionLine(agreed({ kind: 'copy' }), 'none')).toBe('Agreed. Copied for your agent.')
    expect(decisionLine(dismissed(), 'none')).toBe('Moved to Dismissed. Later reviews won’t raise it again.')
  })

  it('has nothing to say while it is to check or addressed', () => {
    expect(decisionLine(finding(), 'none')).toBeNull()
    expect(decisionLine(agreed(null), 'none')).not.toBeNull()
    expect(decisionLine({ ...agreed(null), history: [entry('addressed')] }, 'none')).toBeNull()
  })
})

describe('foundLine and statusLine', () => {
  it('says where the review found it', () => {
    expect(foundLine(finding({ found: { ...finding().found, head: '4f2a1c9e000' } }))).toBe('Found at 4f2a1c9')
    expect(foundLine(finding({ found: { ...finding().found, own: true } }))).toBe('Found in your checkout')
  })

  it('says what a later review saw, at its head', () => {
    expect(statusLine(entry('addressed'))).toBe('Addressed at 9be012a')
    expect(statusLine(entry('seen-again'))).toBe('Seen again at 9be012a')
    expect(statusLine(entry('still-there'))).toBe('Still there at 9be012a')
    expect(statusLine(entry('worse'))).toBe('Worse at 9be012a')
    expect(statusLine(entry('gone'))).toBe('Gone at 9be012a')
  })
})

describe('addressedBy', () => {
  it('is the entry that addressed it, even with a later one after', () => {
    const addressed = entry('addressed')
    expect(addressedBy(finding({ history: [entry('still-there'), addressed, entry('seen-again')] }))).toBe(addressed)
  })

  it('is null while it isn’t addressed', () => {
    expect(addressedBy(finding({ history: [entry('still-there')] }))).toBeNull()
    expect(addressedBy(dismissed({ history: [entry('gone')] }))).toBeNull()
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

describe('viewerCommentedOn', () => {
  it("finds the viewer's thread on the lines", () => {
    expect(viewerCommentedOn([view('t1', 'Me')], 'me', PATH, place)).toBe(true)
  })

  it("leaves out someone else's thread, and the viewer's on other lines or files", () => {
    expect(viewerCommentedOn([view('t1', 'anna')], 'me', PATH, place)).toBe(false)
    expect(viewerCommentedOn([view('t1', 'me', { start: 30, end: 31 })], 'me', PATH, place)).toBe(false)
    expect(viewerCommentedOn([view('t1', 'me', { path: 'other.ts' })], 'me', PATH, place)).toBe(false)
  })
})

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

describe('viewerRepliedIn', () => {
  const later = '2026-12-12T11:00:00Z'

  it('finds a message of the viewer after the time', () => {
    const thread = view('t1', 'bot', {
      messages: [
        { login: 'bot', at: AT },
        { login: 'me', at: later },
      ],
    })

    expect(viewerRepliedIn(thread, 'me', AT)).toBe(true)
    expect(viewerRepliedIn(thread, 'me', later)).toBe(false)
    expect(viewerRepliedIn(null, 'me', AT)).toBe(false)
  })
})

describe('findingSections and findingOrder', () => {
  const toCheck = finding({ key: 'f1', order: 1, severity: 'low' })
  const urgent = finding({ key: 'f2', order: 2, severity: 'high' })
  const agreedOne = { ...agreed(null), key: 'f3', order: 3 }
  const addressed = finding({ key: 'f4', order: 4, history: [entry('addressed')] })
  const all = [addressed, agreedOne, toCheck, urgent]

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
    expect(rowMark(finding(), 'none')).toBeNull()
    expect(rowMark(agreed(null), 'none')).toBe('agreed')
    expect(rowMark(agreed(comment), 'draft')).toBe('draft')
    expect(rowMark(agreed(reply), 'draft')).toBe('draft')
    expect(rowMark(agreed(comment), 'sent')).toBe('agreed')
    expect(rowMark(dismissed(), 'none')).toBe('dismissed')
    expect(rowMark(finding({ history: [entry('addressed')] }), 'none')).toBe('addressed')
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
