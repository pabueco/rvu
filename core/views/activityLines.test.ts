import { describe, expect, it } from 'vitest'
import { DEFAULT_POLICY, type StatePolicy } from '../domain/threadState'
import { emptyLocalState } from '../domain/threadView'
import type { Actor, ConvEvent, PullRequest, PullSnapshot } from '../domain/types'
import {
  ben,
  ciBot,
  context,
  inline,
  jonas,
  mainThread,
  push,
  review,
  reviewLine,
  summaryThread,
  t,
} from '../testing/activity'
import { anna, codeThread, comment, me, pr, snapshot } from '../testing/builders'
import { lineCategory, lineTarget, placeRun, prEvents, prLines } from './activityLines'

const lines = (s: PullSnapshot, lineContext = context) => prLines(s, prEvents(s, lineContext.policy), lineContext)

/** The lines of what was said and done, without the PR being opened. */
const conversation = (s: PullSnapshot, lineContext = context) =>
  lines(s, lineContext).filter(line => line.kind !== 'opened')

describe('prLines', () => {
  it('says a comment in the main thread was commented', () => {
    const p = pr(1)
    const main = mainThread(p)
    const s = snapshot(p, { threads: [main], events: [comment(main.key, p.key, anna, t(1))] })

    expect(conversation(s).map(line => line.action)).toEqual(['commented'])
  })

  it('says whether a code comment started its thread or replied, and how many replies followed', () => {
    const p = pr(1)
    const code = codeThread(p, '1')
    const s = snapshot(p, {
      threads: [code],
      events: [comment(code.key, p.key, anna, t(1)), comment(code.key, p.key, me, t(2))],
    })

    // The comment's header says where, as a review's comments do.
    expect(conversation(s)).toMatchObject([
      { action: 'commented', replies: 1 },
      { action: 'replied', replies: 0 },
    ])
  })

  it('says when someone mentions you', () => {
    const p = pr(1)
    const main = mainThread(p)
    const code = codeThread(p, '1')
    const s = snapshot(p, {
      threads: [main, code],
      events: [
        comment(main.key, p.key, anna, t(1), '@me look'),
        comment(code.key, p.key, anna, t(2), 'and here @me'),
        comment(main.key, p.key, me, t(3), 'note to @me'),
      ],
    })

    expect(conversation(s).map(line => line.action)).toEqual(['mentioned you', 'mentioned you', 'commented'])
  })

  it("folds a review's inline comments into its line", () => {
    const p = pr(1)
    const code = codeThread(p, '1')
    const approval = review(p, anna, t(5), 'APPROVED', { body: 'LGTM', inlineCommentCount: 3 })
    const s = snapshot(p, {
      threads: [code, summaryThread(p, approval)],
      events: [
        inline(code, anna, t(2), approval.id),
        inline(code, anna, t(3), approval.id),
        inline(code, anna, t(4), approval.id),
        approval,
      ],
    })

    const result = conversation(s)
    expect(result).toHaveLength(1)
    const line = reviewLine(result[0])
    expect(line.reviewState).toBe('APPROVED')
    expect(line.action).toBe('')
    expect(line.comments).toHaveLength(3)
    expect(line.threadKey).toBe(approval.threadKey)
  })

  it("counts the replies after each of a review's comments", () => {
    const p = pr(1)
    const code = codeThread(p, '1')
    const mine = review(p, me, t(1), 'COMMENTED', { body: 'Some notes', inlineCommentCount: 1 })
    const s = snapshot(p, {
      threads: [code, summaryThread(p, mine)],
      events: [
        inline(code, me, t(1), mine.id),
        mine,
        comment(code.key, p.key, anna, t(2)),
        comment(code.key, p.key, jonas, t(3)),
      ],
    })

    const line = reviewLine(conversation(s).find(line => line.kind === 'review'))
    expect(line.action).toBe('reviewed')
    expect(line.comments[0]!.replies).toBe(2)
  })

  it("joins one person's inline comments outside a review", () => {
    const p = pr(1)
    const first = codeThread(p, '1')
    const second = codeThread(p, '2', { path: 'b.ts' })
    const r1 = review(p, anna, t(1), 'COMMENTED', { inlineCommentCount: 1 })
    const r2 = review(p, anna, t(3), 'COMMENTED', { inlineCommentCount: 1 })
    const s = snapshot(p, {
      threads: [first, second],
      events: [inline(first, anna, t(1), r1.id), r1, inline(second, anna, t(3), r2.id), r2],
    })

    const result = conversation(s)
    expect(result).toHaveLength(1)
    const line = reviewLine(result[0])
    expect(line.action).toBe('reviewed')
    expect(line.actor).toEqual(anna)
    expect(line.event).toBeNull()
    expect(line.comments).toHaveLength(2)
    expect(line.reviewIds).toEqual([r1.id, r2.id])
    expect(line.threadKey).toBe(first.key)
  })

  it('reads a lone inline comment as a comment', () => {
    const p = pr(1)
    const code = codeThread(p, '1')
    const wrapper = review(p, anna, t(1), 'COMMENTED', { inlineCommentCount: 1 })
    const s = snapshot(p, { threads: [code], events: [inline(code, anna, t(1), wrapper.id), wrapper] })

    const result = conversation(s)
    expect(result.map(line => [line.kind, line.action])).toEqual([['comment', 'commented']])
  })

  it('joins back-to-back pushes and names the pusher', () => {
    const p = pr(1)
    const s = snapshot(p, { events: [push(p, anna, t(1)), push(p, anna, t(2))] })

    const result = conversation(s)
    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({ kind: 'push', action: 'pushed 2 commits', actor: anna, at: t(2) })
  })

  it('gives back-to-back pushes by two people a line each', () => {
    const p = pr(1)
    const s = snapshot(p, { events: [push(p, ciBot, t(1)), push(p, ciBot, t(2)), push(p, me, t(3))] })

    expect(conversation(s).map(line => [line.actor?.login, line.action])).toEqual([
      ['ci-bot', 'pushed 2 commits'],
      ['me', 'pushed'],
    ])
  })

  it('leaves out the pushes a PR was opened with, as opening it says so', () => {
    const p = pr(1, { createdAt: t(2) })
    const s = snapshot(p, { events: [push(p, me, t(1)), push(p, me, t(2)), push(p, me, t(3))] })

    expect(lines(s).map(line => [line.kind, line.action])).toEqual([
      ['opened', 'opened it'],
      ['push', 'pushed'],
    ])
  })

  it('leaves out what the thread states leave out', () => {
    const p = pr(1)
    const main = mainThread(p)
    const code = codeThread(p, '1')
    const s = snapshot(p, {
      threads: [main, code],
      events: [
        comment(main.key, p.key, jonas, t(1)),
        { ...comment(main.key, p.key, anna, t(2)), minimized: true },
        { ...comment(code.key, p.key, me, t(3)), pending: true },
      ],
    })
    const ignoringJonas: StatePolicy = { ...DEFAULT_POLICY, ignoredLogins: ['JONAS'] }

    expect(conversation(s, { ...context, policy: ignoringJonas })).toEqual([])
  })

  it('shows a bot on a code thread, and in the main thread only when counted', () => {
    const p = pr(1)
    const main = mainThread(p)
    const code = codeThread(p, '1')
    const s = snapshot(p, {
      threads: [main, code],
      events: [comment(code.key, p.key, ciBot, t(1)), comment(main.key, p.key, ciBot, t(2))],
    })
    const countingTheBot: StatePolicy = { ...DEFAULT_POLICY, countedBots: ['ci-bot'] }

    expect(conversation(s).map(line => line.action)).toEqual(['commented'])
    expect(conversation(s, { ...context, policy: countingTheBot }).map(line => line.action)).toEqual([
      'commented',
      'commented',
    ])
  })

  it('lists review requests, and asking again', () => {
    const stats = { additions: 210, deletions: 48, changedFiles: 9 }
    const p = pr(1, { stats })
    const requests = (s: PullSnapshot) => lines(s).filter(line => line.kind === 'request')

    const asked = snapshot(p, { reviewRequestedAt: { me: t(2) }, reviewRequestedBy: { me: 'anna' } })
    expect(requests(asked)).toMatchObject([{ action: 'requested your review', actor: anna, stats }])

    const approval = review(p, me, t(1), 'APPROVED')
    const askedAgain = snapshot(p, {
      threads: [summaryThread(p, approval)],
      events: [approval],
      reviewRequestedAt: { me: t(2) },
      reviewRequestedBy: { me: 'anna' },
    })
    expect(requests(askedAgain)).toMatchObject([{ action: 'asked for your review again' }])

    const mine = snapshot(pr(1, { author: me, stats }), {
      reviewRequestedAt: { jonas: t(3) },
      reviewRequestedBy: { jonas: 'me' },
    })
    expect(requests(mine)).toMatchObject([{ action: 'asked jonas to review', actor: me, stats: null }])

    const named = (reviewRequests: PullRequest['reviewRequests'], events: ConvEvent[] = []) =>
      snapshot(pr(1, { author: me, reviewRequests }), { events, reviewRequestedAt: { 'jonas-k': t(3) } })
    const jonasK: Actor = { login: 'Jonas-K', kind: 'user' }
    expect(requests(named([{ kind: 'user', login: 'Jonas-K' }]))[0]!.action).toBe('asked Jonas-K to review')
    expect(requests(named([], [review(p, jonasK, t(4), 'APPROVED')]))[0]!.action).toBe('asked Jonas-K to review')
    expect(requests(named([]))[0]!.action).toBe('asked jonas-k to review')
  })

  it('lists opening, and merging or closing with who did it', () => {
    const kinds = (s: PullSnapshot) =>
      lines(s).map(line => ({ kind: line.kind, action: line.action, actor: line.actor }))

    expect(kinds(snapshot(pr(1, { isDraft: true })))).toEqual([
      { kind: 'opened', action: 'opened a draft', actor: anna },
    ])

    const merged = pr(1, { status: 'closed', merged: true, closedAt: t(9), closedBy: ben })
    expect(kinds(snapshot(merged)).at(-1)).toEqual({ kind: 'merged', action: 'merged it', actor: ben })

    const closed = pr(1, { status: 'closed', closedAt: t(9), closedBy: anna })
    expect(kinds(snapshot(closed)).at(-1)).toEqual({ kind: 'closed', action: 'closed it', actor: anna })

    const mergedWithoutTime = pr(1, { status: 'closed', merged: true, closedBy: ben })
    expect(kinds(snapshot(mergedWithoutTime)).map(line => line.kind)).toEqual(['opened'])

    const storedBeforeClosedBy = pr(1, { status: 'closed', merged: true, closedAt: t(9) })
    expect(kinds(snapshot(storedBeforeClosedBy)).at(-1)).toEqual({ kind: 'merged', action: 'merged it', actor: null })
  })

  it('marks unread what others wrote after the read marker, on open PRs only', () => {
    const open = pr(1)
    const main = mainThread(open)
    const code = codeThread(open, '1')
    const r1 = review(open, anna, t(5), 'COMMENTED', { inlineCommentCount: 1 })
    const r2 = review(open, anna, t(6), 'COMMENTED', { inlineCommentCount: 1 })
    const events = [
      comment(main.key, open.key, anna, t(1)),
      comment(main.key, open.key, anna, t(3)),
      comment(main.key, open.key, me, t(4)),
      inline(code, anna, t(5), r1.id),
      r1,
      inline(code, anna, t(6), r2.id),
      r2,
    ]
    const read = { ...emptyLocalState(), readThrough: { [main.key]: t(2), [code.key]: t(5) } }
    const readContext = { ...context, local: read }
    const unread = (p: PullRequest) =>
      conversation(snapshot(p, { threads: [main, code], events }), readContext).map(line => line.unread)

    expect(unread(open)).toEqual([false, true, false, true])
    expect(unread({ ...open, status: 'closed' })).toEqual([false, false, false, false])
  })

  it("keeps a ghost user's comment", () => {
    const p = pr(1)
    const main = mainThread(p)
    const ghostComment: ConvEvent = { ...comment(main.key, p.key, anna, t(1)), actor: null }
    const s = snapshot(p, { threads: [main], events: [ghostComment] })

    expect(conversation(s)).toMatchObject([{ kind: 'comment', actor: null, action: 'commented' }])
  })
})

describe('lineCategory', () => {
  it("sorts each kind into the What filter's categories", () => {
    const p = pr(1, { status: 'closed', merged: true, closedAt: t(9), closedBy: ben })
    const main = mainThread(p)
    const approval = review(p, me, t(2), 'APPROVED')
    const merged = snapshot(p, {
      threads: [main, summaryThread(p, approval)],
      events: [comment(main.key, p.key, anna, t(1)), approval, push(p, anna, t(3))],
      reviewRequestedAt: { me: t(4) },
      reviewRequestedBy: { me: 'anna' },
    })
    const closed = snapshot({ ...p, merged: false })
    const categories = (s: PullSnapshot) => lines(s).map(line => [line.kind, lineCategory(line)])

    expect(categories(merged)).toEqual([
      ['opened', 'lifecycle'],
      ['comment', 'comments'],
      ['review', 'reviews'],
      ['push', 'pushes'],
      ['request', 'requests'],
      ['merged', 'lifecycle'],
    ])
    expect(categories(closed)).toContainEqual(['closed', 'lifecycle'])
  })
})

describe('lineTarget', () => {
  it('opens a comment at itself, and a review at its message', () => {
    const p = pr(1)
    const code = codeThread(p, '1')
    const approval = review(p, anna, t(2), 'APPROVED', { body: 'Looks good' })
    const said = comment(code.key, p.key, anna, t(1))
    const s = snapshot(p, { threads: [code, summaryThread(p, approval)], events: [said, approval] })

    expect(conversation(s).map(lineTarget)).toEqual([
      { prKey: p.key, thread: { key: code.key, messageId: said.id } },
      { prKey: p.key, thread: { key: approval.threadKey, messageId: approval.id } },
    ])
  })

  it('opens a review without a message at its first comment', () => {
    const p = pr(1)
    const first = codeThread(p, '1')
    const wrapper = review(p, anna, t(2), 'COMMENTED', { inlineCommentCount: 2 })
    const second = codeThread(p, '2', { path: 'b.ts' })
    const firstComment = inline(first, anna, t(1), wrapper.id)
    const s = snapshot(p, {
      threads: [first, second],
      events: [firstComment, inline(second, anna, t(2), wrapper.id), wrapper],
    })

    const line = reviewLine(conversation(s)[0])
    expect(lineTarget(line)).toEqual({ prKey: p.key, thread: { key: first.key, messageId: firstComment.id } })
  })

  it('opens the PR for anything else', () => {
    const p = pr(1)
    const s = snapshot(p, { events: [push(p, anna, t(3))] })

    expect(lines(s).map(lineTarget)).toEqual([
      { prKey: p.key, thread: null },
      { prKey: p.key, thread: null },
    ])
  })
})

describe('placeRun', () => {
  const at = (...places: number[]) => places.map(place => ({ place }))

  it('gives the ends of three or more places in a row', () => {
    expect(placeRun(at(1, 2, 3, 4))).toEqual({ first: { place: 1 }, last: { place: 4 } })
  })

  it('lists two places whole', () => {
    expect(placeRun(at(2, 3))).toBeNull()
  })

  it('lists places with a gap whole', () => {
    expect(placeRun(at(1, 2, 4))).toBeNull()
  })
})
