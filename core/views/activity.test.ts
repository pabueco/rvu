import { describe, expect, it } from 'vitest'
import type { PrRole } from '../domain/roles'
import { DEFAULT_POLICY, type StatePolicy } from '../domain/threadState'
import { emptyLocalState } from '../domain/threadView'
import type { Actor, ConvEvent, PullRequest, PullSnapshot, ThreadRecord, Viewer } from '../domain/types'
import { anna, codeThread, comment, me, pr, snapshot } from '../testing/builders'
import {
  buildActivity,
  flatLines,
  lineCategory,
  prEvents,
  prLines,
  type ActivityFilters,
  type ActivityInput,
  type ActivityLine,
  type ActivityPage,
  type ActivityStack,
  type LineContext,
} from './activity'

const viewer: Viewer = { login: 'me', teams: [] }
const jonas: Actor = { login: 'jonas', kind: 'user' }
const ben: Actor = { login: 'ben', kind: 'user' }
const ciBot: Actor = { login: 'ci-bot', kind: 'bot' }

const context: LineContext = { viewer, local: emptyLocalState(), policy: DEFAULT_POLICY }

const t = (minute: number) => `2026-12-03T10:${String(minute).padStart(2, '0')}:00Z`

function mainThread(p: PullRequest): ThreadRecord {
  return { ...codeThread(p, 'main'), key: `${p.key}:main`, kind: 'main', path: null, lineRange: null }
}

let eventCount = 0

function review(p: PullRequest, actor: Actor, at: string, state: string, extra: Partial<ConvEvent> = {}): ConvEvent {
  const id = `review${eventCount++}`
  const shown = Boolean(extra.body?.trim()) || state !== 'COMMENTED'
  return {
    id,
    kind: 'review',
    prKey: p.key,
    at,
    actor,
    body: '',
    reviewState: state,
    inlineCommentCount: 0,
    ...(shown ? { threadKey: `${p.key}:r:${id}` } : {}),
    ...extra,
  }
}

/** The thread GitHub gives a review that says something. */
function summaryThread(p: PullRequest, event: ConvEvent): ThreadRecord {
  return { ...mainThread(p), key: event.threadKey!, kind: 'review_summary' }
}

function push(p: PullRequest, actor: Actor | null, at: string, extra: Partial<ConvEvent> = {}): ConvEvent {
  return { id: `${p.key}:push${eventCount++}`, kind: 'push', prKey: p.key, at, actor, commit: 'abcdef1234', ...extra }
}

/** An inline comment filed in a review. */
function inline(thread: ThreadRecord, actor: Actor, at: string, reviewId: string): ConvEvent {
  return { ...comment(thread.key, thread.prKey, actor, at), reviewId }
}

const lines = (s: PullSnapshot, lineContext = context) => prLines(s, prEvents(s, lineContext.policy), lineContext)

/** The lines of what was said and done, without the PR being opened. */
const conversation = (s: PullSnapshot, lineContext = context) =>
  lines(s, lineContext).filter(line => line.kind !== 'opened')

const reviewLine = (line: ActivityLine | undefined) => {
  if (line?.kind !== 'review') throw new Error(`Expected a review line, got ${line?.kind}`)
  return line
}

describe('prLines', () => {
  it('says a comment in the main thread was commented', () => {
    const p = pr(1)
    const main = mainThread(p)
    const s = snapshot(p, { threads: [main], events: [comment(main.key, p.key, anna, t(1))] })

    expect(conversation(s).map(line => line.action)).toEqual(['commented'])
  })

  it('says where a code comment started or replied', () => {
    const p = pr(1)
    const code = codeThread(p, '1')
    const s = snapshot(p, {
      threads: [code],
      events: [comment(code.key, p.key, anna, t(1)), comment(code.key, p.key, me, t(2))],
    })

    expect(conversation(s).map(line => line.action)).toEqual(['commented on a.ts:1', 'replied in a.ts:1'])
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

    expect(conversation(s).map(line => line.action)).toEqual([
      'mentioned you in the main thread',
      'mentioned you in a.ts:1',
      'commented',
    ])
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
    expect(result.map(line => [line.kind, line.action])).toEqual([['comment', 'commented on a.ts:1']])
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

    expect(conversation(s).map(line => line.action)).toEqual(['commented on a.ts:1'])
    expect(conversation(s, { ...context, policy: countingTheBot }).map(line => line.action)).toEqual([
      'commented on a.ts:1',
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

const noFilters: ActivityFilters = { repo: null, role: 'all', people: null, categories: [] }

/** The page on Thursday 2026-12-03 at noon UTC, with nothing filtered or followed. */
function build(input: Partial<ActivityInput> = {}): ActivityPage {
  return buildActivity({
    snapshots: [],
    stackOf: () => null,
    roleOf: () => 'mine',
    viewer,
    local: emptyLocalState(),
    policy: DEFAULT_POLICY,
    filters: noFilters,
    follow: null,
    timeZone: 'UTC',
    now: new Date('2026-12-03T12:00:00Z'),
    earlierDays: 0,
    seenAt: null,
    ...input,
  })
}

const filtered = (filters: Partial<ActivityFilters>) => ({ filters: { ...noFilters, ...filters } })

const on = (date: string, time = '10:00') => `${date}T${time}:00Z`

/** A PR whose main thread holds these comments, each by an actor at a time. */
function talk(number: number, said: [Actor | null, string][], extra: Partial<PullRequest> = {}): PullSnapshot {
  const p = pr(number, extra)
  const main = mainThread(p)
  const events = said.map(([actor, at]) => ({ ...comment(main.key, p.key, anna, at), actor }))
  return snapshot(p, { threads: [main], events })
}

/** A PR the viewer pushed to once. */
function pushedTo(number: number, at: string, kind: 'push' | 'force_push' = 'force_push'): PullSnapshot {
  const p = pr(number)
  return snapshot(p, { events: [push(p, me, at, { kind })] })
}

/** A stack of these PRs, top first, keyed by its bottom PR as the app's stacks are. */
function newStack(...numbers: number[]): ActivityStack {
  return { key: `o/r#${numbers.at(-1)}`, title: 'Session refresh', prKeys: numbers.map(n => `o/r#${n}`), tone: null }
}

const lookup = (stack: ActivityStack) => (prKey: string) => (stack.prKeys.includes(prKey) ? stack : null)

const dates = (page: ActivityPage) => page.days.map(day => day.date)
const entries = (page: ActivityPage) => page.days.flatMap(day => day.entries)
const shownLines = (page: ActivityPage) => entries(page).flatMap(entry => entry.lines)

describe('buildActivity', () => {
  it('opens on today and the last earlier day with activity', () => {
    const page = build({
      now: new Date('2026-11-30T12:00:00Z'),
      snapshots: [
        talk(1, [
          [anna, on('2026-11-25')],
          [anna, on('2026-11-27')],
        ]),
      ],
    })

    expect(dates(page)).toEqual(['2026-11-30', '2026-11-27'])
    expect(page.days.map(day => day.name)).toEqual(['Today', 'Friday'])
    expect(page.earlier).toEqual({ name: 'Wednesday' })
    expect(page.end).toBeNull()
  })

  it('shows today even with nothing in it', () => {
    const unreadConversation = { ...talk(2, [[anna, on('2026-12-03')]]), detailUpdatedAt: null }
    const page = build({ snapshots: [talk(1, [[anna, on('2026-12-02')]]), unreadConversation] })

    expect(page.days[0]).toMatchObject({ date: '2026-12-03', name: 'Today', label: 'Dec 3', entries: [] })
    expect(page.days[1]).toMatchObject({ date: '2026-12-02', name: 'Yesterday', label: 'Dec 2' })
  })

  it('adds an earlier day for each one asked for', () => {
    const s = talk(1, [
      [anna, on('2026-11-30')],
      [anna, on('2026-12-01')],
      [anna, on('2026-12-02')],
    ])
    const page = build({ snapshots: [s], earlierDays: 1 })

    expect(dates(page)).toEqual(['2026-12-03', '2026-12-02', '2026-12-01'])
    expect(page.earlier).toEqual({ name: 'Monday' })
  })

  it('ends at two weeks', () => {
    const s = talk(1, [
      [anna, on('2026-11-19')],
      [anna, on('2026-11-20')],
    ])
    const page = build({ snapshots: [s], earlierDays: 5 })

    expect(dates(page)).toEqual(['2026-12-03', '2026-11-20'])
    expect(page.earlier).toBeNull()
    expect(page.end).toBe('twoWeeks')
  })

  it('puts days in the local time zone', () => {
    const page = build({ timeZone: 'Europe/Berlin', snapshots: [talk(1, [[anna, '2026-12-02T23:30:00Z']])] })

    expect(dates(page)).toEqual(['2026-12-03'])
    expect(page.days[0]!.entries).toHaveLength(1)
  })

  it('makes one entry of a run on one PR, its lines oldest first', () => {
    const page = build({
      snapshots: [
        talk(1, [
          [anna, t(3)],
          [me, t(2)],
          [anna, t(1)],
        ]),
      ],
    })

    expect(entries(page)).toHaveLength(1)
    expect(entries(page)[0]!.subject).toEqual({ kind: 'pr', prKey: 'o/r#1' })
    expect(entries(page)[0]!.lines.map(line => line.at)).toEqual([t(1), t(2), t(3)])
  })

  it('starts a new entry when another PR comes between', () => {
    const page = build({
      snapshots: [
        talk(1, [
          [anna, t(1)],
          [anna, t(3)],
        ]),
        talk(2, [[anna, t(2)]]),
      ],
    })

    expect(entries(page).map(entry => entry.subject)).toEqual([
      { kind: 'pr', prKey: 'o/r#1' },
      { kind: 'pr', prKey: 'o/r#2' },
      { kind: 'pr', prKey: 'o/r#1' },
    ])
  })

  it('makes one entry of a run on one stack', () => {
    const session = newStack(2, 1)
    const page = build({ snapshots: [talk(1, [[anna, t(1)]]), talk(2, [[anna, t(2)]])], stackOf: lookup(session) })

    expect(entries(page).map(entry => entry.subject)).toEqual([
      { kind: 'stack', stack: session, prKeys: ['o/r#2', 'o/r#1'] },
    ])
  })

  it('filters before forming entries', () => {
    const page = build({
      snapshots: [
        talk(1, [
          [me, t(1)],
          [me, t(3)],
        ]),
        talk(2, [[anna, t(2)]]),
      ],
      ...filtered({ people: { kind: 'person', login: 'me' } }),
    })

    expect(entries(page)).toHaveLength(1)
    expect(entries(page)[0]!.lines).toHaveLength(2)
  })

  it('filters by repo, role, people and category', () => {
    const p1 = pr(1)
    const main1 = mainThread(p1)
    const first = snapshot(p1, {
      threads: [main1],
      events: [comment(main1.key, p1.key, anna, t(1)), push(p1, anna, t(2))],
    })
    const otherRepo = talk(2, [[jonas, t(3)]], { repo: 'x/y', key: 'x/y#2' })
    const p3 = pr(3)
    const main3 = mainThread(p3)
    const code3 = codeThread(p3, '1')
    const reviewing = snapshot(p3, {
      threads: [main3, code3],
      events: [comment(code3.key, p3.key, ciBot, t(4)), comment(main3.key, p3.key, me, t(5))],
    })
    const roleOf = (prKey: string): PrRole => (prKey === p3.key ? 'reviewing' : 'mine')
    const shown = (filters: Partial<ActivityFilters>) =>
      shownLines(build({ snapshots: [first, otherRepo, reviewing], roleOf, ...filtered(filters) })).map(line => [
        line.prKey,
        line.kind,
        line.actor?.login,
      ])

    expect(shown({ repo: 'x/y' })).toEqual([['x/y#2', 'comment', 'jonas']])
    expect(shown({ role: 'reviewing' })).toEqual([
      ['o/r#3', 'comment', 'ci-bot'],
      ['o/r#3', 'comment', 'me'],
    ])
    expect(shown({ people: { kind: 'bots' } })).toEqual([['o/r#3', 'comment', 'ci-bot']])
    expect(shown({ people: { kind: 'people' } })).toEqual([
      ['x/y#2', 'comment', 'jonas'],
      ['o/r#1', 'comment', 'anna'],
      ['o/r#1', 'push', 'anna'],
    ])
    expect(shown({ categories: ['pushes'] })).toEqual([['o/r#1', 'push', 'anna']])
  })

  it('matches a person whatever the case of their login', () => {
    const page = build({
      snapshots: [
        talk(1, [
          [me, t(1)],
          [anna, t(2)],
        ]),
      ],
      ...filtered({ people: { kind: 'person', login: 'ME' } }),
    })

    expect(shownLines(page).map(line => line.actor?.login)).toEqual(['me'])
  })

  it('reads one push to every PR of a stack as one line', () => {
    const session = newStack(3, 2, 1)
    const page = build({
      snapshots: [pushedTo(1, t(0)), pushedTo(2, t(1)), pushedTo(3, t(2))],
      stackOf: lookup(session),
    })

    expect(shownLines(page)).toMatchObject([
      {
        kind: 'push',
        prKey: 'o/r#3',
        actor: me,
        at: t(2),
        action: 'force-pushed all 3 PRs',
        stackPrKeys: ['o/r#3', 'o/r#2', 'o/r#1'],
        places: [],
      },
    ])
  })

  it('reads one push to some PRs of a stack as one line', () => {
    const stackOf = lookup(newStack(3, 2, 1))
    const page = build({ snapshots: [pushedTo(2, t(1)), pushedTo(3, t(2))], stackOf })

    expect(shownLines(page)).toHaveLength(1)
    const line = shownLines(page)[0]!
    expect(line).toMatchObject({ prKey: 'o/r#3', action: 'force-pushed 2 PRs', stackPrKeys: ['o/r#3', 'o/r#2'] })
    expect(line.places.map(place => place.place)).toEqual([2, 3])

    const withPlainPush = build({ snapshots: [pushedTo(2, t(1), 'push'), pushedTo(3, t(2))], stackOf })
    expect(shownLines(withPlainPush).map(line => line.action)).toEqual(['pushed 2 PRs'])
  })

  it('keeps pushes apart that are further apart than ten minutes', () => {
    const page = build({ snapshots: [pushedTo(2, t(0)), pushedTo(3, t(11))], stackOf: lookup(newStack(3, 2, 1)) })

    expect(shownLines(page).map(line => [line.prKey, line.action])).toEqual([
      ['o/r#2', 'force-pushed'],
      ['o/r#3', 'force-pushed'],
    ])
  })

  it('gives places only in a stack entry of several PRs', () => {
    const stackOf = lookup(newStack(2, 1))
    const both = build({ snapshots: [talk(1, [[anna, t(1)]]), talk(2, [[anna, t(2)]])], stackOf })
    const one = build({ snapshots: [talk(2, [[anna, t(2)]])], stackOf })

    expect(shownLines(both).map(line => line.places)).toEqual([
      [{ prKey: 'o/r#1', place: 1 }],
      [{ prKey: 'o/r#2', place: 2 }],
    ])
    expect(shownLines(one).map(line => line.places)).toEqual([[]])
  })

  it('counts entries per role, each as its tab would show them', () => {
    const roles: Record<string, PrRole> = { 'o/r#1': 'mine', 'o/r#2': 'reviewing', 'o/r#3': 'involved' }
    const snapshots = [
      talk(1, [
        [anna, t(1)],
        [anna, t(3)],
      ]),
      talk(2, [[anna, t(2)]]),
      talk(3, [[anna, t(4)]]),
    ]
    const page = build({ snapshots, roleOf: prKey => roles[prKey]!, ...filtered({ role: 'reviewing' }) })

    expect(page.roleCounts).toEqual({ all: 4, mine: 1, reviewing: 1 })
  })

  it('counts people before the People filter, and not ghosts', () => {
    const p = pr(1)
    const main = mainThread(p)
    const code = codeThread(p, '1')
    const s = snapshot(p, {
      threads: [main, code],
      events: [
        comment(main.key, p.key, me, t(1)),
        comment(main.key, p.key, anna, t(2)),
        comment(main.key, p.key, jonas, t(3)),
        comment(main.key, p.key, anna, t(4)),
        comment(code.key, p.key, ciBot, t(5)),
        { ...comment(main.key, p.key, anna, t(6)), actor: null },
      ],
    })
    const page = build({ snapshots: [s], ...filtered({ people: { kind: 'person', login: 'jonas' } }) })
    const ghostLines = shownLines(build({ snapshots: [s] })).filter(line => line.actor === null)

    expect(ghostLines).toHaveLength(1)
    expect(page.people).toEqual({
      viewer: 1,
      people: [
        { actor: anna, count: 2 },
        { actor: ciBot, count: 1 },
        { actor: jonas, count: 1 },
      ],
      peopleTotal: 3,
      botsTotal: 1,
    })
  })

  it('places You were here above the newest entry from before it', () => {
    const snapshots = [
      talk(1, [[anna, on('2026-12-02', '10:00')]]),
      talk(2, [[anna, on('2026-12-03', '09:00')]]),
      talk(3, [[anna, on('2026-12-03', '11:00')]]),
    ]
    const seenToday = build({ snapshots, seenAt: on('2026-12-03', '10:00') })
    const seenYesterday = build({ snapshots, seenAt: on('2026-12-02', '11:00') })

    expect(seenToday.days.map(day => day.seenBefore)).toEqual([1, null])
    expect(seenYesterday.days.map(day => day.seenBefore)).toEqual([null, 0])
  })

  it('shows no You were here line with nothing above it', () => {
    const page = build({ snapshots: [talk(1, [[anna, t(1)]]), talk(2, [[anna, on('2026-12-02')]])], seenAt: t(5) })

    expect(page.days.map(day => day.seenBefore)).toEqual([null, null])
  })

  it('compares times whatever their precision', () => {
    const page = build({
      snapshots: [talk(1, [[anna, '2026-12-03T10:00:00Z']]), talk(2, [[anna, '2026-12-03T10:30:00Z']])],
      seenAt: '2026-12-03T10:00:00.000Z',
    })

    expect(page.days[0]!.seenBefore).toBe(1)
  })

  it('follows one PR back to the day it opened', () => {
    const followed = talk(
      1,
      [
        [anna, on('2026-11-10')],
        [anna, t(1)],
      ],
      { createdAt: on('2026-11-01', '09:00') },
    )
    const other = talk(2, [[anna, t(2)]])
    const page = build({
      snapshots: [followed, other],
      follow: { kind: 'pr', prKey: 'o/r#1' },
      roleOf: () => 'reviewing',
      ...filtered({ repo: 'x/y', role: 'mine' }),
    })

    expect(dates(page)).toEqual(['2026-12-03', '2026-11-10', '2026-11-01'])
    expect(shownLines(page).map(line => [line.prKey, line.kind])).toEqual([
      ['o/r#1', 'comment'],
      ['o/r#1', 'comment'],
      ['o/r#1', 'opened'],
    ])
    expect(page.earlier).toBeNull()
    expect(page.end).toBe('prStart')
  })

  it('gives each line of a followed PR its own entry, so You were here can sit between them', () => {
    const followed = talk(1, [
      [anna, t(1)],
      [me, t(2)],
      [anna, t(3)],
    ])
    const page = build({
      snapshots: [followed],
      follow: { kind: 'pr', prKey: 'o/r#1' },
      stackOf: lookup(newStack(2, 1)),
      seenAt: t(2),
    })

    expect(page.days[0]!.entries.map(entry => [entry.subject, entry.lines.map(line => line.at)])).toEqual([
      [{ kind: 'pr', prKey: 'o/r#1' }, [t(3)]],
      [{ kind: 'pr', prKey: 'o/r#1' }, [t(2)]],
      [{ kind: 'pr', prKey: 'o/r#1' }, [t(1)]],
    ])
    expect(page.days[0]!.seenBefore).toBe(1)
    expect(flatLines(page.days[0]!).map(line => line.at)).toEqual([t(1), t(2), t(3)])
  })

  it('follows a stack by PR, with a push to several PRs as its own entry', () => {
    const session = newStack(3, 2, 1)
    const p1 = pr(1, { createdAt: on('2026-11-02') })
    const main1 = mainThread(p1)
    const bottom = snapshot(p1, {
      threads: [main1],
      events: [
        comment(main1.key, p1.key, anna, t(1)),
        push(p1, me, t(2), { kind: 'force_push' }),
        comment(main1.key, p1.key, anna, t(4)),
      ],
    })
    const p2 = pr(2, { createdAt: on('2026-11-05') })
    const middle = snapshot(p2, { events: [push(p2, me, t(3), { kind: 'force_push' })] })
    const top = talk(3, [[anna, on('2026-11-06', '11:00')]], { createdAt: on('2026-11-06') })
    const page = build({
      snapshots: [bottom, middle, top, talk(4, [[anna, t(5)]])],
      stackOf: lookup(session),
      follow: { kind: 'stack', stack: session },
    })

    expect(page.days[0]!.entries.map(entry => entry.subject)).toEqual([
      { kind: 'pr', prKey: 'o/r#1' },
      { kind: 'stack', stack: session, prKeys: ['o/r#2', 'o/r#1'] },
      { kind: 'pr', prKey: 'o/r#1' },
    ])
    expect(dates(page)).toEqual(['2026-12-03', '2026-11-06', '2026-11-05', '2026-11-02'])
    expect(page.earlier).toBeNull()
    expect(page.end).toBeNull()
  })

  it('keeps an event just inside the two weeks, in a time zone a day ahead', () => {
    // Noon UTC is already Friday 4 December on Kiritimati, so the range starts Saturday 21 November there.
    const page = build({
      timeZone: 'Pacific/Kiritimati',
      earlierDays: 13,
      snapshots: [
        talk(1, [
          [anna, on('2026-11-20', '09:30')],
          [anna, on('2026-11-20', '10:30')],
        ]),
      ],
    })

    expect(dates(page)).toEqual(['2026-12-04', '2026-11-21'])
    expect(shownLines(page).map(line => line.at)).toEqual([on('2026-11-20', '10:30')])
  })

  it("keeps a review's comments on the day it was submitted", () => {
    const p = pr(1)
    const code = codeThread(p, '1')
    const reviewed = (writtenAt: string, submittedAt: string) => {
      const submitted = review(p, me, submittedAt, 'COMMENTED', { body: 'Some notes', inlineCommentCount: 1 })
      const events = [inline(code, me, writtenAt, submitted.id), submitted]
      return build({ snapshots: [snapshot(p, { threads: [code, summaryThread(p, submitted)], events })] })
    }

    const yesterdayToToday = reviewed(on('2026-12-02', '22:00'), on('2026-12-03', '09:00'))
    expect(dates(yesterdayToToday)).toEqual(['2026-12-03'])
    expect(reviewLine(shownLines(yesterdayToToday)[0]).comments).toHaveLength(1)

    const intoTheRange = reviewed(on('2026-11-19', '23:00'), on('2026-11-20', '08:00'))
    expect(dates(intoTheRange)).toEqual(['2026-12-03', '2026-11-20'])
    expect(shownLines(intoTheRange)).toHaveLength(1)
    expect(reviewLine(shownLines(intoTheRange)[0]).comments).toHaveLength(1)

    const writtenLongBefore = reviewed(on('2026-11-10'), on('2026-11-20', '08:00'))
    expect(reviewLine(shownLines(writtenLongBefore)[0]).comments).toHaveLength(1)
  })
})
