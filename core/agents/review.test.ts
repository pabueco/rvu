import { describe, expect, it } from 'vitest'
import type { ThreadView } from '../domain/threadView'
import { finding } from '../testing/builders'
import type { Finding } from './findings'
import type { Part } from './parts'
import {
  endReview,
  interruptReview,
  isReviewUnread,
  judgedThreads,
  latestVerdict,
  newestReview,
  newReview,
  reviewContext,
  reviewNews,
  reviewNotification,
  verdictReply,
  verdictTitle,
  withFinish,
  withMapped,
  withPart,
  withVerdict,
  type Review,
  type ThreadVerdict,
} from './review'

const review = (over: Partial<Review> = {}): Review => ({
  ...newReview({
    id: 'r1',
    prKey: 'o/r#214',
    typeId: 't',
    typeName: 'Default',
    scope: 'findings',
    agentId: 'a',
    runId: 'run1',
    sessionId: 's',
    worktree: '/w',
    own: false,
    base: 'b',
    head: 'h',
    startedAt: '2026-12-01T10:00:00Z',
  }),
  ...over,
})

const verdict = (over: Partial<ThreadVerdict> = {}): ThreadVerdict => ({
  threadKey: 't1',
  verdict: 'doesnt-hold',
  reason: 'The guard is there.',
  regions: [],
  threadAt: '2026-12-01T09:00:00Z',
  at: '2026-12-01T10:30:00Z',
  ...over,
})

const finished = { summary: 'Adds plans.', notCovered: 'Docs.' }

describe('ending', () => {
  it('is done when it finished, whatever the exit code', () => {
    const done = withFinish(review(), finished)

    expect(endReview(done, { exitCode: 0, stopped: false }, 'T').status).toBe('done')
    expect(endReview(done, { exitCode: 1, stopped: false }, 'T').status).toBe('done')
  })

  it('failed without finishing, with the exit code', () => {
    expect(endReview(review(), { exitCode: 2, stopped: false }, 'T')).toMatchObject({
      status: 'failed',
      exitCode: 2,
      endedAt: 'T',
    })
  })

  it('is stopped, and read, when the viewer stopped it', () => {
    const stopped = endReview(review(), { exitCode: null, stopped: true }, 'T')

    expect(stopped).toMatchObject({ status: 'stopped', readAt: 'T' })
    expect(isReviewUnread(stopped)).toBe(false)
  })

  it('interrupts a running one, as read, since quitting cut it off; it leaves an ended one', () => {
    const interrupted = interruptReview(review(), 'T')

    expect(interrupted).toMatchObject({ status: 'interrupted', endedAt: 'T', readAt: 'T' })
    expect(isReviewUnread(interrupted)).toBe(false)

    const done = endReview(withFinish(review(), finished), { exitCode: 0, stopped: false }, 'T')
    expect(interruptReview(done, 'T2')).toBe(done)
  })

  it('is unread once ended, until read', () => {
    const ended = endReview(review(), { exitCode: 0, stopped: false }, 'T')

    expect(isReviewUnread(review())).toBe(false)
    expect(isReviewUnread(ended)).toBe(true)
    expect(isReviewUnread({ ...ended, readAt: 'T2' })).toBe(false)
  })
})

describe('verdicts', () => {
  it('replaces the verdict on the same thread', () => {
    const once = withVerdict(review(), verdict())
    const twice = withVerdict(once, verdict({ verdict: 'cant-tell' }))

    expect(twice.verdicts).toHaveLength(1)
    expect(twice.verdicts[0]?.verdict).toBe('cant-tell')
  })

  it('takes the newest verdict on a thread across reviews', () => {
    const r1 = withVerdict(review({ id: 'r1' }), verdict({ at: '2026-12-01T10:30:00Z' }))
    const r2 = withVerdict(review({ id: 'r2' }), verdict({ at: '2026-12-02T10:30:00Z' }))

    expect(latestVerdict([r1, r2], 't1')?.review.id).toBe('r2')
    expect(latestVerdict([r1, r2], 'other')).toBeNull()
  })

  it('lists threads not changed since their verdict', () => {
    const judged = withVerdict(withVerdict(review(), verdict()), verdict({ threadKey: 't2' }))
    const view = (key: string, at: string) => ({ thread: { key }, lastMessage: { at } }) as unknown as ThreadView

    expect(judgedThreads([judged], [view('t1', '2026-12-01T09:00:00Z'), view('t2', '2026-12-01T09:30:00Z')])).toEqual([
      { thread: 't1', verdict: 'doesnt-hold', reason: 'The guard is there.' },
    ])
  })
})

describe('newestReview', () => {
  it('is the one started last, whatever the order', () => {
    const older = review({ id: 'r1', startedAt: '2026-12-01T10:00:00Z' })
    const newer = review({ id: 'r2', startedAt: '2026-12-02T10:00:00Z' })

    expect(newestReview([newer, older])?.id).toBe('r2')
    expect(newestReview([older, newer])?.id).toBe('r2')
    expect(newestReview([])).toBeNull()
  })
})

describe('reviewContext', () => {
  const titled = (key: string, over: Partial<Finding> = {}) => finding({ key, title: `Title ${key}`, ...over })

  it('has the newest done review summary and every finding with its section', () => {
    const old = endReview(
      withFinish(review({ id: 'r1' }), { ...finished, summary: 'Old.' }),
      { exitCode: 0, stopped: false },
      'T',
    )
    const newer = endReview(
      withFinish(review({ id: 'r2', startedAt: '2026-12-02T10:00:00Z' }), finished),
      { exitCode: 0, stopped: false },
      'T',
    )
    const agreed = titled('f2', { decision: { kind: 'agreed', at: 'T', handoff: null } })

    expect(reviewContext([newer, old], [titled('f1'), agreed])).toEqual({
      summary: 'Adds plans.',
      findings: [
        { key: 'f1', kind: 'Regression', section: 'to-check', title: 'Title f1' },
        { key: 'f2', kind: 'Regression', section: 'agreed', title: 'Title f2' },
      ],
    })
  })

  it('has an empty summary when none finished, and is null with nothing', () => {
    expect(reviewContext([review()], [titled('f1')])?.summary).toBe('')
    expect(reviewContext([review()], [])).toBeNull()
  })
})

const part = (id: string, title = id): Part => ({
  id,
  kind: 'unmentioned',
  title,
  summary: '',
  changes: [],
  moves: [],
})

describe('parts', () => {
  it('withPart adds a part, and the same id replaces it in place', () => {
    const first = withPart(withPart(review(), part('p1')).review, part('p2')).review
    const again = withPart(first, part('p1', 'New title'))
    const added = withPart(again.review, part('p3'))

    expect(again.replaced).toBe(true)
    expect(again.review.parts.map(p => p.title)).toEqual(['New title', 'p2'])
    expect(added.replaced).toBe(false)
    expect(added.review.parts.map(p => p.id)).toEqual(['p1', 'p2', 'p3'])
  })

  it('withMapped records the coverage', () => {
    const mapped = { uncovered: [], generated: ['lock.json'] }

    expect(withMapped(review(), mapped).mapped).toEqual(mapped)
  })
})

describe('reviewNews', () => {
  it('says what a findings review left to check', () => {
    expect(reviewNews(review(), 0)).toBe('nothing to check')
    expect(reviewNews(review(), 3)).toBe('3 findings to check')
  })

  it("says a map review's parts", () => {
    const map = { ...review({ scope: 'map' }), parts: [part('p1'), part('p2')] }

    expect(reviewNews(map, 0)).toBe('2 parts')
  })
})

describe('notifications', () => {
  const pr = { number: 214, title: 'Add plans' }
  const target = { kind: 'review', prKey: 'o/r#214', reviewId: 'r1' }
  const done = endReview(withFinish(review(), finished), { exitCode: 0, stopped: false }, 'T')
  const failed = endReview(review(), { exitCode: 1, stopped: false }, 'T')

  it("says a map review's parts", () => {
    const map = endReview(
      withFinish({ ...review({ scope: 'map' }), parts: [part('p1'), part('p2')] }, finished),
      { exitCode: 0, stopped: false },
      'T',
    )

    expect(reviewNotification(map, 0, pr, 'always')?.title).toBe('Review done · 2 parts')
  })

  it('says how many findings to check', () => {
    expect(reviewNotification(done, 3, pr, 'always')).toEqual({
      title: 'Review done · 3 findings to check',
      body: 'Add plans',
      target,
    })
    expect(reviewNotification(done, 1, pr, 'always')?.title).toBe('Review done · 1 finding to check')
    expect(reviewNotification(done, 0, pr, 'always')?.title).toBe('Review done · nothing to check')
  })

  it('reports a failure unless notifications are off', () => {
    expect(reviewNotification(failed, 0, pr, 'failures')?.title).toBe('The review stopped without finishing · #214')
    expect(reviewNotification(failed, 0, pr, 'never')).toBeNull()
    expect(reviewNotification(done, 3, pr, 'failures')).toBeNull()
  })

  it('is silent for what the viewer did', () => {
    const stopped = endReview(review(), { exitCode: null, stopped: true }, 'T')

    expect(reviewNotification(stopped, 0, pr, 'always')).toBeNull()
    expect(reviewNotification(interruptReview(review(), 'T'), 0, pr, 'always')).toBeNull()
  })
})

describe('verdictReply', () => {
  const place = (path: string, start: number) => ({
    path,
    at: 'head' as const,
    start,
    end: start,
    firstLine: '',
    role: '',
    commit: 'h',
    changed: true,
  })

  it('gives the reason, then the places', () => {
    expect(
      verdictReply(verdict({ reason: 'Every account gets a plan.', regions: [place('server/accounts.ts', 40)] })),
    ).toBe('Every account gets a plan.\n\nSee `server/accounts.ts:40`.')
  })

  it('is only the reason without regions', () => {
    expect(verdictReply(verdict({ reason: 'Fine.' }))).toBe('Fine.')
  })
})

describe('verdictTitle', () => {
  it('says what the review made of the thread', () => {
    expect(verdictTitle('doesnt-hold')).toBe('The review: doesn’t hold')
    expect(verdictTitle('cant-tell')).toBe('The review: can’t tell')
  })
})
