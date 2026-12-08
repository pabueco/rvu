import { describe, expect, it } from 'vitest'
import {
  closedPrThreadViews,
  emptyLocalState,
  deriveThreadViews,
  isUnreadMessage,
  MARKED_UNREAD,
  messageToOpenAt,
  readThroughOf,
  type LocalState,
  type ThreadView,
} from '../domain/threadView'
import type { ConvEvent, PullRequest, PullSnapshot, ThreadRecord, Viewer } from '../domain/types'
import { buildSidebarRepo } from './sidebar'
import { groupByStackAndPr } from './threadGroups'
import {
  inboxView,
  isLongWaiting,
  needsYouByPr,
  needsYouSinceByPr,
  prView,
  runView,
  stackView,
  THREAD_SORTS,
  viewOf,
  waitingView,
} from './threadViews'

const viewer: Viewer = { login: 'me', teams: [] }

function pr(number: number, extra: Partial<PullRequest> = {}): PullRequest {
  return {
    key: `o/r#${number}`,
    nodeId: `n${number}`,
    repo: 'o/r',
    number,
    title: '',
    url: '',
    author: { login: 'me', kind: 'user' },
    isDraft: false,
    isCrossRepository: false,
    baseRef: 'main',
    baseOid: 'base',
    headRef: 'x',
    headOid: 'x',
    createdAt: 't0',
    updatedAt: 't9',
    assignees: [],
    labels: [],
    reviewRequests: [],
    status: 'open',
    merged: false,
    stats: null,
    signals: null,
    ...extra,
  }
}

function thread(prKey: string, id: string, extra: Partial<ThreadRecord> = {}): ThreadRecord {
  return {
    key: `${prKey}:t:${id}`,
    prKey,
    kind: 'code',
    remoteId: id,
    isResolved: false,
    isOutdated: false,
    path: 'a.ts',
    lineRange: null,
    diffHunk: null,
    can: { reply: true, resolve: true, unresolve: false },
    url: '',
    ...extra,
  }
}

const main = (prKey: string) => thread(prKey, 'main', { key: `${prKey}:main`, kind: 'main', path: null })

const message = (t: ThreadRecord, at: string, login = 'anna'): ConvEvent => ({
  id: `${t.key}:${at}`,
  kind: 'comment',
  prKey: t.prKey,
  threadKey: t.key,
  at,
  actor: { login, kind: 'user' },
  body: 'hi',
})

function snap(p: PullRequest, threads: ThreadRecord[], events: ConvEvent[] = []): PullSnapshot {
  return { pr: p, threads, events, detailUpdatedAt: p.updatedAt, pushActivity: [], pushActivityHead: null }
}

const derive = (snapshots: PullSnapshot[], local: LocalState = emptyLocalState()) =>
  deriveThreadViews({ snapshots, viewer, local })

const description = (p: PullRequest, login: string, body: string): ConvEvent => ({
  id: `${p.key}:description`,
  kind: 'description',
  prKey: p.key,
  threadKey: `${p.key}:main`,
  at: 't1',
  actor: { login, kind: 'user' },
  body,
})

describe('the description view', () => {
  const others = pr(4, { author: { login: 'anna', kind: 'user' } })
  const views = derive([snap(others, [main(others.key)], [description(others, 'anna', 'Hey @me, have a look')])])

  it('is pinned above the main thread, quiet and read', () => {
    const [overview, pinned] = runView(prView(others.key, 'PR'), views)
    expect(overview!.threads.map(t => [t.thread.kind, t.state, t.unread])).toEqual([['description', 'quiet', false]])
    expect(pinned!.threads.map(t => t.thread.kind)).toEqual(['main'])
  })

  it('leaves a mention to the main thread, so it shows up once in the inbox', () => {
    const [inbox] = runView(inboxView, views)
    expect(inbox!.threads.map(t => t.thread.kind)).toEqual(['main'])
  })

  it('isn’t there without a description', () => {
    expect(derive([snap(others, [main(others.key)])]).map(v => v.thread.kind)).toEqual(['main'])
  })
})

describe('deriveThreadViews', () => {
  it('skips closed PRs', () => {
    const t = thread('o/r#1', 'a')
    expect(derive([snap(pr(1, { status: 'closed' }), [t], [message(t, 't1')])])).toEqual([])
  })

  it("gives a closed PR's threads when asked for that PR, with no review request on them", () => {
    const merged = pr(1, {
      status: 'closed',
      merged: true,
      author: { login: 'anna', kind: 'user' },
      reviewRequests: [{ kind: 'user', login: 'me' }],
    })
    const code = thread(merged.key, 'a')
    const views = closedPrThreadViews(snap(merged, [main(merged.key), code], [message(code, 't1')]), {
      viewer,
      local: emptyLocalState(),
    })

    expect(views.map(v => [v.thread.key, v.messages.length])).toEqual([
      ['o/r#1:main', 0],
      ['o/r#1:t:a', 1],
    ])
    expect(views.find(v => v.thread.kind === 'main')?.reviewRequest).toBeUndefined()
  })

  it("leaves nothing on a closed PR to anyone, while what's settled stays so", () => {
    const merged = pr(1, { status: 'closed', merged: true })
    const asked = thread(merged.key, 'a')
    const resolved = thread(merged.key, 'b', { isResolved: true })
    const views = closedPrThreadViews(
      snap(merged, [asked, resolved], [message(asked, 't1'), message(resolved, 't2')]),
      { viewer, local: emptyLocalState() },
    )

    expect(views.map(v => [v.thread.key, v.state, v.awaitingSince])).toEqual([
      ['o/r#1:t:a', 'quiet', null],
      ['o/r#1:t:b', 'resolved', null],
    ])
    expect(views[0]!.reason).toBe('The PR was merged, so nothing is expected here.')
  })

  it('puts a direct review request on the main thread, before the details arrive too', () => {
    const others = { author: { login: 'anna', kind: 'user' as const } }
    const direct = derive([snap(pr(1, { ...others, reviewRequests: [{ kind: 'user', login: 'me' }] }), [])])
    expect(direct.map(v => [v.thread.key, v.state])).toEqual([['o/r#1:main', 'needs_you']])

    const loaded = derive([
      snap(pr(1, { ...others, reviewRequests: [{ kind: 'user', login: 'me' }] }), [main('o/r#1')]),
    ])
    expect(loaded.map(v => [v.thread.key, v.state, v.reviewRequest?.at])).toEqual([['o/r#1:main', 'needs_you', 't0']])

    const team = derive([snap(pr(1, { ...others, reviewRequests: [{ kind: 'team', slug: 'o/core' }] }), [])])
    expect(team).toEqual([])
  })

  it('clears a review request marked done', () => {
    const local = emptyLocalState()
    local.overrides['o/r#1:main'] = { state: 'done', at: 't1' }
    const [view] = derive([snap(pr(1, { reviewRequests: [{ kind: 'user', login: 'me' }] }), [])], local)
    expect(view!.state).toBe('done')
  })

  it('applies overrides and sent replies from local state', () => {
    const a = thread('o/r#1', 'a')
    const b = thread('o/r#1', 'b', { kind: 'review_summary' })
    const local = emptyLocalState()
    local.overrides[a.key] = { state: 'done', at: 't9' }
    local.sentReplies[b.key] = 't9'
    const views = derive([snap(pr(1), [a, b], [message(a, 't1'), message(b, 't1')])], local)
    expect(views.map(v => v.state)).toEqual(['done', 'waiting'])
    expect(views[0]!.overridden).toBe(true)
  })

  it("doesn't count a thread as overridden once GitHub has resolved it", () => {
    const t = thread('o/r#1', 'a', { isResolved: true })
    const local = emptyLocalState()
    local.overrides[t.key] = { state: 'done', at: 't9' }
    const [view] = derive([snap(pr(1), [t], [message(t, 't1')])], local)
    expect(view).toMatchObject({ state: 'resolved', overridden: false })
  })

  describe('unread', () => {
    const t = thread('o/r#1', 'a')
    const events = [message(t, '2026-01-02T00:00:00Z')]

    it('messages older than adding the repo start as read', () => {
      const local = emptyLocalState()
      local.repoAddedAt['o/r'] = '2026-02-01T00:00:00Z'
      expect(derive([snap(pr(1), [t], events)], local)[0]!.unread).toBe(false)
    })

    it('messages newer than adding the repo are unread', () => {
      const local = emptyLocalState()
      local.repoAddedAt['o/r'] = '2026-01-01T00:00:00Z'
      expect(derive([snap(pr(1), [t], events)], local)[0]!.unread).toBe(true)
    })

    it('reading marks it, and a new message unmarks it', () => {
      const local = emptyLocalState()
      local.readThrough[t.key] = '2026-01-02T00:00:00Z'
      expect(derive([snap(pr(1), [t], events)], local)[0]!.unread).toBe(false)
      const newer = [...events, message(t, '2026-01-03T00:00:00Z')]
      expect(derive([snap(pr(1), [t], newer)], local)[0]!.unread).toBe(true)
    })

    it("the viewer's own messages never make a thread unread", () => {
      const own = [message(t, '2026-01-02T00:00:00Z', 'me')]
      expect(derive([snap(pr(1), [t], own)])[0]!.unread).toBe(false)
    })

    describe('marked unread', () => {
      const marked = () => {
        const local = emptyLocalState()
        local.readThrough[t.key] = MARKED_UNREAD
        return local
      }

      it('holds for a thread already read', () => {
        expect(derive([snap(pr(1), [t], events)], marked())[0]!.unread).toBe(true)
      })

      it('holds for messages older than adding the repo', () => {
        const local = marked()
        local.repoAddedAt['o/r'] = '2026-02-01T00:00:00Z'
        expect(derive([snap(pr(1), [t], events)], local)[0]!.unread).toBe(true)
      })

      it("holds for a thread with only the viewer's own messages", () => {
        const own = [message(t, '2026-01-02T00:00:00Z', 'me')]
        expect(derive([snap(pr(1), [t], own)], marked())[0]!.unread).toBe(true)
      })

      it('ends once the thread is read again', () => {
        const local = marked()
        local.readThrough[t.key] = '2026-01-02T00:00:00Z'
        expect(derive([snap(pr(1), [t], events)], local)[0]!.unread).toBe(false)
      })

      it('works on a review request', () => {
        const requested = snap(
          pr(1, { author: { login: 'anna', kind: 'user' }, reviewRequests: [{ kind: 'user', login: 'me' }] }),
          [],
        )
        const key = 'o/r#1:main'
        const local = emptyLocalState()
        local.readThrough[key] = 't1'
        expect(derive([requested], local)[0]!.unread).toBe(false)
        local.readThrough[key] = MARKED_UNREAD
        expect(derive([requested], local)[0]!.unread).toBe(true)
      })

      it('comes back when the viewer is asked to review again', () => {
        const requested = snap(
          pr(1, { author: { login: 'anna', kind: 'user' }, reviewRequests: [{ kind: 'user', login: 'me' }] }),
          [],
        )
        const local = emptyLocalState()
        local.readThrough['o/r#1:main'] = 't5'
        expect(derive([{ ...requested, reviewRequestedAt: { me: 't3' } }], local)[0]!.unread).toBe(false)
        expect(derive([{ ...requested, reviewRequestedAt: { me: 't7' } }], local)[0]!.unread).toBe(true)
      })
    })
  })
})

describe('views', () => {
  const a = thread('o/r#1', 'a')
  const b = thread('o/r#1', 'b')
  const c = thread('o/r#2', 'c')
  const resolved = thread('o/r#1', 'r', { isResolved: true })
  const quiet = thread('o/r#1', 'q')
  const views = derive([
    snap(pr(1), [main('o/r#1'), a, b, resolved, quiet], [message(a, 't5'), message(b, 't2'), message(resolved, 't1')]),
    snap(pr(2), [c], [message(c, 't3'), message(c, 't4', 'me')]),
  ])

  it('inbox holds only needs-you threads, newest first, across PRs', () => {
    const [group] = runView(inboxView, views)
    expect(group!.threads.map(t => t.thread.key)).toEqual([a.key, b.key])
  })

  it('inbox orders by the time on the card, not when the wait began', () => {
    const early = thread('o/r#3', 'early')
    const late = thread('o/r#3', 'late')
    const [group] = runView(
      inboxView,
      derive([snap(pr(3), [early, late], [message(early, 't1'), message(early, 't8'), message(late, 't5')])]),
    )
    expect(group!.threads.map(t => t.thread.key)).toEqual([early.key, late.key])
  })

  it('inbox places a review request by its time among the others', () => {
    const t = thread('o/r#3', 't')
    const request = snap(
      pr(4, {
        author: { login: 'anna', kind: 'user' },
        createdAt: 't5',
        reviewRequests: [{ kind: 'user', login: 'me' }],
      }),
      [],
    )
    const [group] = runView(inboxView, derive([snap(pr(3), [t], [message(t, 't1')]), request]))
    expect(group!.threads.map(v => v.thread.kind)).toEqual(['main', 'code'])
  })

  it('waiting is newest first too', () => {
    const older = thread('o/r#3', 'older')
    const newer = thread('o/r#3', 'newer')
    const [group] = runView(
      waitingView,
      derive([snap(pr(3), [older, newer], [message(older, 't1', 'me'), message(newer, 't2', 'me')])]),
    )
    expect(group!.threads.map(t => t.thread.key)).toEqual([newer.key, older.key])
  })

  it("waiting holds the viewer's turn-taken threads", () => {
    const [group] = runView(waitingView, views)
    expect(group!.threads.map(t => t.thread.key)).toEqual([c.key])
  })

  it('a PR pins its main conversation, then groups by state in spec order', () => {
    const groups = runView(prView('o/r#1', 'PR'), views)
    expect(groups.map(g => g.key)).toEqual(['overview', 'main', 'needs_you', 'quiet', 'resolved'])
    expect(groups[1]!.threads[0]!.thread.kind).toBe('main')
    expect(groups.at(-1)).toMatchObject({ collapsedByDefault: true, dimmed: true })
  })

  it('a PR puts done threads above resolved ones, both collapsed and dimmed', () => {
    const done = thread('o/r#3', 'done')
    const gone = thread('o/r#3', 'gone', { isResolved: true })
    const local = emptyLocalState()
    local.overrides[done.key] = { state: 'done', at: 't9' }
    const groups = runView(
      prView('o/r#3', 'PR'),
      derive([snap(pr(3), [done, gone], [message(done, 't1'), message(gone, 't1')])], local),
    )
    expect(groups.filter(g => g.threads.length).map(g => g.key)).toEqual(['done', 'resolved'])
    expect(groups.find(g => g.key === 'done')?.label).toBe('Done for you')
    for (const group of groups.filter(g => g.threads.length)) {
      expect(group).toMatchObject({ collapsedByDefault: true, dimmed: true })
    }
  })

  it("offers resolving in a PR's done and addressed sections only", () => {
    const groups = runView(prView('o/r#1', 'PR'), views)
    expect(groups.filter(g => g.resolvable).map(g => g.key)).toEqual([])
    const done = thread('o/r#3', 'done')
    const outdated = thread('o/r#3', 'outdated', { isOutdated: true })
    const local = emptyLocalState()
    local.overrides[done.key] = { state: 'done', at: 't9' }
    const push: ConvEvent = { id: 'p', kind: 'push', prKey: 'o/r#3', at: 't2', actor: null }
    const withBoth = runView(
      prView('o/r#3', 'PR'),
      derive([snap(pr(3), [done, outdated], [message(done, 't1'), message(outdated, 't1'), push])], local),
    )
    expect(withBoth.filter(g => g.resolvable).map(g => g.key)).toEqual(['addressed', 'done'])
  })

  it('a PR only shows its own threads', () => {
    const groups = runView(prView('o/r#2', 'PR'), views)
    expect(groups.flatMap(g => g.threads).every(t => t.pr.number === 2)).toBe(true)
  })

  it('counts needs-you per PR', () => {
    expect(Object.fromEntries(needsYouByPr(views))).toEqual({ 'o/r#1': 2 })
  })

  it("says since when each PR's longest-waiting needs-you thread waits", () => {
    const waiting = (prKey: string, state: ThreadView['state'], awaitingSince: string | null) =>
      ({ pr: { key: prKey }, state, awaitingSince }) as ThreadView
    const since = needsYouSinceByPr([
      waiting('o/r#1', 'needs_you', 't3'),
      waiting('o/r#1', 'needs_you', 't1'),
      waiting('o/r#1', 'waiting', 't0'),
      waiting('o/r#2', 'needs_you', null),
    ])
    expect(Object.fromEntries(since)).toEqual({ 'o/r#1': 't1' })
  })

  it('stays fast at the size of a real repo', () => {
    const snapshots = Array.from({ length: 500 }, (_, i) => {
      const p = pr(i + 1)
      const threads = Array.from({ length: 3 }, (_, j) => thread(p.key, String(j)))
      const events = threads.flatMap(t => Array.from({ length: 6 }, (_, k) => message(t, `t${k}`)))
      return snap(p, threads, events)
    })
    const started = performance.now()
    const all = derive(snapshots)
    runView(inboxView, all)
    needsYouByPr(all)
    const elapsed = performance.now() - started
    expect(all).toHaveLength(1500)
    expect(elapsed).toBeLessThan(100)
  })
})

describe('review threads', () => {
  const key = 'o/r#1:r:R'
  const summary = (extra: Partial<ConvEvent> = {}): PullSnapshot => ({
    pr: pr(1),
    threads: [thread('o/r#1', 'R', { key, kind: 'review_summary', path: null })],
    events: [
      {
        id: 'R',
        kind: 'review',
        prKey: 'o/r#1',
        threadKey: key,
        at: 't5',
        reviewState: 'APPROVED',
        actor: { login: 'anna', kind: 'user' },
        body: '',
        ...extra,
      },
    ],
    detailUpdatedAt: null,
    pushActivity: [],
    pushActivityHead: null,
  })
  const derive = (s: PullSnapshot) => deriveThreadViews({ snapshots: [s], viewer, local: emptyLocalState() })

  it('carries the review, so a card can show its verdict', () => {
    const [view] = derive(summary())
    expect(view!.review?.reviewState).toBe('APPROVED')
    expect(view!.lastMessage?.id).toBe('R')
  })

  it("carries a bot's review, which isn't a message", () => {
    const [view] = derive(summary({ actor: { login: 'cursor', kind: 'bot' }, reviewState: 'CHANGES_REQUESTED' }))
    expect(view!.lastMessage).toBeNull()
    expect(view!.review?.reviewState).toBe('CHANGES_REQUESTED')
  })

  it('has no review on other threads', () => {
    const s = summary()
    s.threads = [main('o/r#1')]
    expect(derive(s)[0]!.review).toBeNull()
  })

  it('shows a textless approval in its PR, under Quiet and not in the inbox', () => {
    const views = derive(summary())
    expect(runView(inboxView, views).flatMap(g => g.threads)).toEqual([])
    const quiet = runView(prView('o/r#1', ''), views).find(g => g.key === 'quiet')
    expect(quiet?.threads.map(t => t.thread.key)).toEqual([key])
  })

  it("sorts a bot's review by when it was submitted", () => {
    const bot = summary({ actor: { login: 'cursor', kind: 'bot' }, at: 't2' })
    const human = summary({ at: 't3' })
    human.pr = pr(2)
    human.threads = [thread('o/r#2', 'H', { key: 'o/r#2:r:H', kind: 'review_summary', path: null, prKey: 'o/r#2' })]
    human.events = [{ ...human.events[0]!, id: 'H', prKey: 'o/r#2', threadKey: 'o/r#2:r:H', body: 'fine' }]
    const views = deriveThreadViews({ snapshots: [bot, human], viewer, local: emptyLocalState() })
    const sorted = [...views].sort(prView('x', '').sort)
    expect(sorted.map(t => t.review?.id)).toEqual(['H', 'R'])
  })
})

describe('isUnreadMessage', () => {
  const p = pr(7)
  const t = main(p.key)
  const unread = (event: ConvEvent, local: Partial<LocalState>) =>
    isUnreadMessage(event, t, p, viewer, { ...emptyLocalState(), ...local })

  it('is unread when someone else wrote it after the read marker', () => {
    expect(unread(message(t, 't5'), { readThrough: { [t.key]: 't3' } })).toBe(true)
    expect(unread(message(t, 't2'), { readThrough: { [t.key]: 't3' } })).toBe(false)
  })

  it('is read when the viewer wrote it', () => {
    expect(unread(message(t, 't5', 'me'), { readThrough: { [t.key]: 't3' } })).toBe(false)
  })

  it('starts read before the repo was added', () => {
    const local = { repoAddedAt: { [p.repo]: 't4' } }
    expect(unread(message(t, 't3'), local)).toBe(false)
    expect(unread(message(t, 't5'), local)).toBe(true)
  })

  it('is read when the thread was marked unread by hand', () => {
    expect(unread(message(t, 't5'), { readThrough: { [t.key]: MARKED_UNREAD } })).toBe(false)
  })
})

describe('messageToOpenAt', () => {
  const t = thread('o/r#1', 'a')
  const say = (id: string, day: number, login = 'anna') => ({ ...message(t, `2026-01-0${day}T00:00:00Z`, login), id })
  const conversation = [say('one', 1), say('two', 2, 'me'), say('three', 3), say('four', 4)]
  const open = (events: ConvEvent[], readThrough?: string) => {
    const local = emptyLocalState()
    if (readThrough !== undefined) local.readThrough[t.key] = readThrough
    return messageToOpenAt(derive([snap(pr(1), [t], events)], local)[0]!)
  }

  it("is the first message that hasn't been read", () => {
    expect(open(conversation, '2026-01-02T00:00:00Z')).toBe('three')
  })

  it("skips the viewer's own messages when looking for it", () => {
    expect(open([say('one', 1), say('mine', 2, 'me'), say('two', 3)], '2026-01-01T00:00:00Z')).toBe('two')
  })

  it('is the newest message once everything has been read', () => {
    expect(open(conversation, '2026-01-04T00:00:00Z')).toBe('four')
  })

  it("is the newest message when that's the viewer's own", () => {
    expect(open([say('one', 1), say('mine', 2, 'me')], '2026-01-02T00:00:00Z')).toBe('mine')
  })

  it('is the newest message on a thread marked unread, since nothing says where reading stopped', () => {
    expect(open(conversation, MARKED_UNREAD)).toBe('four')
  })

  it("is nothing when the first message is the one, so what's above it stays visible", () => {
    expect(open([say('only', 1)], '2026-01-01T00:00:00Z')).toBeNull()
    expect(open(conversation)).toBeNull()
  })

  it('is nothing on a thread with no messages', () => {
    expect(open([])).toBeNull()
  })

  it('is nothing on a review request', () => {
    const requested = snap(
      pr(1, { author: { login: 'anna', kind: 'user' }, reviewRequests: [{ kind: 'user', login: 'me' }] }),
      [],
    )
    expect(messageToOpenAt(derive([requested])[0]!)).toBeNull()
  })
})

describe('review requests', () => {
  const requested = (extra: Partial<PullSnapshot>): PullSnapshot => ({
    pr: pr(1, {
      author: { login: 'anna', kind: 'user' },
      createdAt: 't1',
      reviewRequests: [{ kind: 'user', login: 'me' }],
    }),
    threads: [],
    events: [],
    detailUpdatedAt: null,
    pushActivity: [],
    pushActivityHead: null,
    ...extra,
  })
  const since = (s: PullSnapshot) =>
    deriveThreadViews({ snapshots: [s], viewer: { login: 'ME', teams: [] }, local: emptyLocalState() })[0]!
      .awaitingSince

  it('date from when you were asked, not from when the PR opened', () => {
    expect(since(requested({ reviewRequestedAt: { me: 't8' } }))).toBe('t8')
  })

  it("fall back to the PR's age until the details arrive", () => {
    expect(since(requested({}))).toBe('t1')
  })

  it("say who asked, by the viewer's lowercase login", () => {
    const view = (extra: Partial<PullSnapshot>) =>
      deriveThreadViews({
        snapshots: [requested(extra)],
        viewer: { login: 'ME', teams: [] },
        local: emptyLocalState(),
      })[0]!
    expect(view({ reviewRequestedBy: { me: 'evan', other: 'lucy' } }).reviewRequest?.by).toBe('evan')
    expect(view({}).reviewRequest?.by).toBeNull()
  })
})

describe("the viewer's approved PR", () => {
  const p = (checks: 'success' | 'pending') =>
    pr(1, {
      headOid: 'h1',
      signals: {
        reviewDecision: 'approved',
        mergeable: 'mergeable',
        checks: { state: checks, total: 1, passed: 0, failed: 0, cancelled: 0, pending: 0 },
      },
    })
  const approval: ConvEvent = {
    id: 'r1',
    kind: 'review',
    prKey: 'o/r#1',
    threadKey: 'o/r#1:r:1',
    at: 't5',
    actor: { login: 'anna', kind: 'user' },
    body: '',
    reviewState: 'APPROVED',
  }
  const mainOf = (s: PullSnapshot) => derive([s]).find(v => v.thread.kind === 'main')!

  it('puts its main thread in the inbox as news', () => {
    const view = mainOf(snap(p('success'), [main('o/r#1')], [approval]))
    expect(view).toMatchObject({
      state: 'needs_you',
      unread: true,
      mergeTurn: { stage: 'ready', at: 't5', headOid: 'h1' },
    })
  })

  it("knows the newest message by someone else, apart from the viewer's own", () => {
    const view = mainOf(
      snap(p('success'), [main('o/r#1')], [approval, message(main('o/r#1'), 't6'), message(main('o/r#1'), 't7', 'me')]),
    )
    expect(view.lastFromOthers?.at).toBe('t6')
    expect(view.lastMessage?.at).toBe('t7')
  })

  it('leaves the main thread to its messages while checks run', () => {
    const view = mainOf(snap(p('pending'), [main('o/r#1')], [approval, message(main('o/r#1'), 't6')]))
    expect(view.state).toBe('needs_you')
    expect(view.mergeTurn).toBeUndefined()
  })
})

describe("a ready PR stacked on one that isn't", () => {
  const below = pr(1, { headRef: 'b1', reviewRequests: [{ kind: 'user', login: 'ben' }] })
  const above = pr(2, {
    baseRef: 'b1',
    headRef: 'b2',
    signals: { reviewDecision: 'approved', mergeable: 'mergeable', checks: null },
  })
  const approval: ConvEvent = {
    id: 'r2',
    kind: 'review',
    prKey: above.key,
    threadKey: `${above.key}:r:1`,
    at: 't5',
    actor: { login: 'anna', kind: 'user' },
    body: '',
    reviewState: 'APPROVED',
  }
  const snapshots = [snap(below, [main(below.key)]), snap(above, [main(above.key)], [approval])]

  it('waits in the Inbox as it does in the Overview', () => {
    const aboveMain = derive(snapshots).find(v => v.thread.key === `${above.key}:main`)!
    expect(aboveMain.state).not.toBe('needs_you')
    expect(aboveMain.mergeTurn).toBeUndefined()

    const stack = buildSidebarRepo({ repo: 'o/r', snapshots, viewer })
      .groups.flatMap(g => g.items)
      .find(i => i.kind === 'stack')
    if (stack?.kind !== 'stack') throw new Error('expected a stack')
    expect(stack.buckets.find(b => b.prKeys.includes(above.key))?.turn).toBe('waiting')
  })
})

describe('isLongWaiting', () => {
  const now = Date.parse('2026-11-25T12:00:00Z')
  const waitingSince = (at: string) => {
    const t = thread('o/r#5', 'w')
    return runView(waitingView, derive([snap(pr(5), [t], [message(t, at, 'me')])]))[0]!.threads[0]!
  }

  it('is late from two days after the last thing said', () => {
    expect(isLongWaiting(waitingSince('2026-11-23T12:00:00Z'), now)).toBe(true)
    expect(isLongWaiting(waitingSince('2026-11-20T09:00:00Z'), now)).toBe(true)
  })

  it('is not late before that', () => {
    expect(isLongWaiting(waitingSince('2026-11-23T12:00:01Z'), now)).toBe(false)
  })
})

describe('longestWaitingFirst', () => {
  it('puts the thread whose turn came first on top, not the one with the oldest last message', () => {
    const a = thread('o/r#1', 'a') // anna at t2 and t8: waiting since t2
    const b = thread('o/r#2', 'b') // anna at t5: waiting since t5
    const views = derive([snap(pr(1), [a], [message(a, 't2'), message(a, 't8')]), snap(pr(2), [b], [message(b, 't5')])])
    // By last activity ascending this would be b (t5), a (t8). By turn it's a (t2), b (t5).
    const inbox = runView({ ...inboxView, sort: THREAD_SORTS.waiting }, views)[0]!.threads
    expect(inbox.map(t => t.thread.key)).toEqual([a.key, b.key])
  })

  it('orders Waiting by the viewer’s last message, oldest first', () => {
    const a = thread('o/r#1', 'a')
    const b = thread('o/r#2', 'b')
    const views = derive([snap(pr(1), [a], [message(a, 't6', 'me')]), snap(pr(2), [b], [message(b, 't3', 'me')])])
    const waiting = runView({ ...waitingView, sort: THREAD_SORTS.waiting }, views)[0]!.threads
    expect(waiting.map(t => t.thread.key)).toEqual([b.key, a.key])
  })

  it('groups a sorted list by its longest-waiting thread first', () => {
    const a = thread('o/r#1', 'a')
    const b = thread('o/r#2', 'b')
    const views = derive([snap(pr(1), [a], [message(a, 't7')]), snap(pr(2), [b], [message(b, 't1')])])
    const sorted = runView({ ...inboxView, sort: THREAD_SORTS.waiting }, views)[0]!.threads
    const groups = groupByStackAndPr(
      sorted,
      t => t.pr.key,
      () => null,
    )
    expect(groups.map(g => g.key)).toEqual(['o/r#2', 'o/r#1'])
  })
})

const lookup = { key: 'o/r#1', title: 'Session refresh', prKeys: ['o/r#3', 'o/r#2', 'o/r#1'] }

describe('viewOf', () => {
  const prs = new Map([['o/r#7', pr(7, { title: 'Fix it' })]])
  const prOf = (key: string) => prs.get(key)

  it('lists the inbox and waiting folders by their views', () => {
    expect(viewOf({ kind: 'folder', id: 'inbox' }, prOf, () => null)).toBe(inboxView)
    expect(viewOf({ kind: 'folder', id: 'waiting' }, prOf, () => null)).toBe(waitingView)
  })

  it('has no thread view for the other folders', () => {
    expect(viewOf({ kind: 'folder', id: 'drafts' }, prOf, () => null)).toBeNull()
    expect(viewOf({ kind: 'folder', id: 'actions' }, prOf, () => null)).toBeNull()
  })

  it('lists a PR by its own view, titled with its number', () => {
    const view = viewOf({ kind: 'pr', prKey: 'o/r#7' }, prOf, () => null)
    expect(view?.id).toBe('pr:o/r#7')
    expect(view?.title).toBe('#7 Fix it')
  })

  it('has none for a PR that is gone', () => {
    expect(viewOf({ kind: 'pr', prKey: 'o/r#8' }, prOf, () => null)).toBeNull()
  })

  it('lists a stack page by its stack’s view', () => {
    const view = viewOf({ kind: 'stack', prKey: 'o/r#3' }, prOf, () => lookup)
    expect(view?.id).toBe('stack:o/r#1')
    expect(view?.title).toBe('Session refresh')
  })

  it('has none for a stack page whose PR is in no stack', () => {
    expect(viewOf({ kind: 'stack', prKey: 'o/r#3' }, prOf, () => null)).toBeNull()
  })

  it('has none for a page', () => {
    expect(viewOf({ kind: 'overview' }, prOf, () => null)).toBeNull()
    expect(viewOf({ kind: 'worktrees' }, prOf, () => null)).toBeNull()
  })
})

describe('stackView', () => {
  it('lists every member’s threads in the state sections, main threads too, and no descriptions', () => {
    const [p1, p2, p3, p9] = [pr(1), pr(2), pr(3), pr(9)] as [PullRequest, PullRequest, PullRequest, PullRequest]
    const code1 = thread(p1.key, 'c1')
    const main3 = main(p3.key)
    const views = derive([
      snap(p1, [code1], [message(code1, '2026-01-01T10:00:00Z')]),
      snap(p2, [], [description(p2, 'anna', 'Why this?')]),
      snap(p3, [main3], [message(main3, '2026-01-01T11:00:00Z')]),
      snap(p9, [thread(p9.key, 'c9')]),
    ])

    const groups = runView(stackView(lookup), views)
    const listed = groups.flatMap(g => g.threads)

    expect(listed.map(t => t.thread.key)).toEqual(expect.arrayContaining([code1.key, main3.key]))
    expect(listed.some(t => t.pr.key === p9.key)).toBe(false)
    expect(listed.some(t => t.thread.kind === 'description')).toBe(false)
    // Only state sections: none of a PR's unlabelled description and main groups.
    expect(groups.every(g => g.label !== null)).toBe(true)
  })
})

describe('readThroughOf', () => {
  it('skips a stand-in, whose time is this machine’s', () => {
    const t = thread('o/r#1', 'a')
    const standIn = { ...message(t, '2026-01-01T11:00:00Z', 'me'), unconfirmed: true }
    const messages = [message(t, '2026-01-01T10:00:00Z'), standIn]

    expect(readThroughOf({ messages })).toBe('2026-01-01T10:00:00Z')
  })

  it('is null with nothing to read', () => {
    expect(readThroughOf({ messages: [] })).toBeNull()
  })
})
