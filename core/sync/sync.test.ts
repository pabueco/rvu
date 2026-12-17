import { describe, expect, it } from 'vitest'
import type { ConvEvent, PrSignals, PullRequest, PullSnapshot, PushActivity, Viewer } from '../domain/types'
import { anna } from '../testing/builders'
import { diffIndex } from './diffIndex'
import { patchSignals, patchThreadStates, SyncEngine, type SyncProgress } from './engine'
import {
  HostError,
  type HostAdapter,
  type PullIndexPage,
  type PullThreadStates,
  type Store,
  type SyncMeta,
} from './interfaces'
import { buildPushEvents, wantsPushActivity } from './pushes'
import { FOCUSED_INTERVAL_MS, INVOLVED_CHECK_INTERVAL_MS, nextDelayMs, UNFOCUSED_INTERVAL_MS } from './schedule'

const viewer: Viewer = { login: 'me', teams: [] }
const signals: PrSignals = { reviewDecision: null, mergeable: 'unknown', checks: null }

function pr(number: number, updatedAt = 't1', extra: Partial<PullRequest> = {}): PullRequest {
  return {
    key: `o/r#${number}`,
    nodeId: `n${number}`,
    repo: 'o/r',
    number,
    title: '',
    url: '',
    author: { login: 'anna', kind: 'user' },
    isDraft: false,
    isCrossRepository: false,
    baseRef: 'main',
    baseOid: 'base',
    headRef: `b${number}`,
    headOid: `h${number}`,
    createdAt: 't0',
    updatedAt,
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

function snapshot(p: PullRequest, extra: Partial<PullSnapshot> = {}): PullSnapshot {
  return {
    pr: p,
    threads: [],
    events: [],
    detailUpdatedAt: p.updatedAt,
    pushActivity: [],
    pushActivityHead: null,
    ...extra,
  }
}

describe('diffIndex', () => {
  it('finds added, updated and pushed PRs', () => {
    const diff = diffIndex({
      cached: [pr(1), pr(2), pr(3)],
      listed: [pr(4, 't2'), pr(2, 't2'), pr(3, 't2', { headOid: 'new' }), pr(1)],
      complete: true,
    })
    expect(diff.added.map(p => p.number)).toEqual([4])
    expect(diff.updated.map(p => p.number)).toEqual([2, 3])
    expect(diff.pushed.map(p => p.number)).toEqual([3])
    expect(diff.gone).toEqual([])
  })

  it('reports PRs that left a complete list as gone', () => {
    const diff = diffIndex({ cached: [pr(1), pr(2)], listed: [pr(1)], complete: true })
    expect(diff.gone).toEqual(['o/r#2'])
  })

  it('on a partial list, only reports PRs inside the listed time window as gone', () => {
    const diff = diffIndex({
      cached: [pr(1, 't5'), pr(2, 't4'), pr(3, 't1')],
      listed: [pr(1, 't5'), pr(9, 't3')],
      complete: false,
    })
    expect(diff.gone).toEqual(['o/r#2'])
  })

  it('does not report closed PRs as gone again', () => {
    const diff = diffIndex({ cached: [pr(1, 't1', { status: 'closed' })], listed: [], complete: true })
    expect(diff.gone).toEqual([])
  })

  it('reopens a PR that comes back', () => {
    const diff = diffIndex({ cached: [pr(1, 't1', { status: 'closed' })], listed: [pr(1, 't1')], complete: true })
    expect(diff.updated.map(p => p.number)).toEqual([1])
  })

  it('treats an empty partial list as saying nothing', () => {
    expect(diffIndex({ cached: [pr(1)], listed: [], complete: false }).gone).toEqual([])
  })
})

const commit = (oid: string, at: string): ConvEvent => ({
  id: oid,
  kind: 'push',
  prKey: 'o/r#1',
  at,
  atApprox: true,
  actor: null,
  commit: oid,
})
const activity = (after: string, at: string, forced = false): PushActivity => ({ at, after, actor: 'anna', forced })

describe('buildPushEvents', () => {
  it('gives every commit in a push the time of that push', () => {
    const s = snapshot(pr(1), { events: [commit('a', 't1'), commit('b', 't2'), commit('c', 't3')] })
    const events = buildPushEvents(s, [activity('b', 't5'), activity('c', 't9')])
    expect(events.map(e => [e.commit, e.at, e.atApprox])).toEqual([
      ['a', 't5', false],
      ['b', 't5', false],
      ['c', 't9', false],
    ])
  })

  it('keeps commit dates, marked approximate, when no push is known', () => {
    const s = snapshot(pr(1), { events: [commit('a', 't1')] })
    expect(buildPushEvents(s, []).map(e => [e.at, e.atApprox])).toEqual([['t1', true]])
  })

  it('leaves other events alone', () => {
    const comment: ConvEvent = { id: 'c', kind: 'comment', prKey: 'o/r#1', at: 't', actor: null }
    const s = snapshot(pr(1), { events: [comment, commit('a', 't1')] })
    expect(buildPushEvents(s, [])[0]).toEqual(comment)
  })

  it('names who pushed', () => {
    const s = snapshot(pr(1), { events: [commit('a', 't1')] })
    expect(buildPushEvents(s, [activity('a', 't2')])[0]!.actor).toEqual({ login: 'anna', kind: 'user' })
  })

  it('leaves out commits a force-push brought in, which shows them', () => {
    const forced: ConvEvent = { id: 'f', kind: 'force_push', prKey: 'o/r#1', at: 't5', actor: null, commit: 'c' }
    const s = snapshot(pr(1), { events: [commit('a', 't1'), commit('b', 't4'), commit('c', 't4'), forced] })

    const withActivity = buildPushEvents(s, [activity('a', 't2'), activity('c', 't5', true)])
    expect(withActivity.map(e => [e.kind, e.commit, e.at])).toEqual([
      ['force_push', 'c', 't5'],
      ['push', 'a', 't2'],
    ])

    // Each commit belongs to the first push known at or after it, which is the force-push here.
    expect(buildPushEvents(s, []).map(e => [e.kind, e.commit])).toEqual([['force_push', 'c']])
  })
})

describe('wantsPushActivity', () => {
  it('wants it for any plain-pushed PR', () => {
    expect(wantsPushActivity(snapshot(pr(1)), false)).toBe(true)
  })

  it('skips it when the head came in through a force-push', () => {
    const forced: ConvEvent = { id: 'f', kind: 'force_push', prKey: 'o/r#1', at: 't', actor: null, commit: 'h1' }
    expect(wantsPushActivity(snapshot(pr(1), { events: [forced] }), false)).toBe(false)
  })

  it('skips it for a closed PR, whose pushes were read while it was open, but as it closes', () => {
    const closed = snapshot(pr(1, 't1', { status: 'closed' }))
    expect(wantsPushActivity(closed, false)).toBe(false)
    expect(wantsPushActivity(closed, false, true)).toBe(true)
  })

  it('wants it for an opened PR without code threads', () => {
    expect(wantsPushActivity(snapshot(pr(1)), true)).toBe(true)
  })

  it('wants it for an opened PR whose head came by force push', () => {
    const forced: ConvEvent = { id: 'f', kind: 'force_push', prKey: 'o/r#1', at: 't', actor: null, commit: 'h1' }
    expect(wantsPushActivity(snapshot(pr(1), { events: [forced] }), true)).toBe(true)
  })
})

describe('nextDelayMs', () => {
  const base = { focused: true, consecutiveFailures: 0, lastError: null, budget: null, now: 0 }

  it('polls faster while focused', () => {
    expect(nextDelayMs(base)).toBe(FOCUSED_INTERVAL_MS)
    expect(nextDelayMs({ ...base, focused: false })).toBe(UNFOCUSED_INTERVAL_MS)
  })

  it('backs off exponentially, up to a limit', () => {
    expect(nextDelayMs({ ...base, consecutiveFailures: 2 })).toBe(FOCUSED_INTERVAL_MS * 4)
    expect(nextDelayMs({ ...base, consecutiveFailures: 30 })).toBe(15 * 60_000)
  })

  it('respects the time a host asks us to wait', () => {
    const lastError = new HostError('rate_limited', 'slow down', 120_000)
    expect(nextDelayMs({ ...base, consecutiveFailures: 1, lastError })).toBe(120_000)
  })

  it('slows down when the budget runs low', () => {
    const budget = { remaining: 10, limit: 5000, resetAt: 300_000 }
    expect(nextDelayMs({ ...base, budget })).toBe(300_000)
    expect(nextDelayMs({ ...base, budget: { ...budget, remaining: 4000 } })).toBe(FOCUSED_INTERVAL_MS)
  })
})

class MemoryStore implements Store {
  snapshots = new Map<string, PullSnapshot>()
  meta = new Map<string, SyncMeta>()
  repos: string[] = []
  listRepos = async () => this.repos
  addRepo = async (r: string) => {
    this.repos.push(r)
  }
  removeRepo = async (r: string) => {
    this.repos = this.repos.filter(x => x !== r)
  }
  loadSnapshots = async () => [...this.snapshots.values()]
  putSnapshots = async (list: PullSnapshot[]) => {
    for (const s of list) this.snapshots.set(s.pr.key, s)
  }
  getSyncMeta = async (r: string) => this.meta.get(r) ?? { etag: null, lastFullAt: 0 }
  setSyncMeta = async (r: string, m: SyncMeta) => {
    this.meta.set(r, m)
  }
  loadLocalState = async () => ({ repoAddedAt: {}, readThrough: {}, overrides: {}, sentReplies: {} })
  markRead = async () => {}
  setOverride = async () => {}
  addSentLink = async () => {}
  listDrafts = async () => []
  saveDraft = async () => {}
  deleteDraft = async () => {}
}

class FakeHost implements HostAdapter {
  pulls: PullRequest[] = []
  /** PRs that left the index. Detail reads still find them. */
  closed: PullRequest[] = []
  etag = 'e1'
  pageSize = 100
  listCalls: { page: number; etag: string | null }[] = []
  fetchCalls: string[][] = []
  activityCalls: string[] = []
  sweepCalls: string[][] = []
  threadStates: PullThreadStates[] = []
  failOverSize: number | null = null
  dropped = new Set<string>()
  detail: (p: PullRequest) => Partial<PullSnapshot> = () => ({})
  /** Which PRs search reports. Everything by default, so other tests see all of them. */
  involved: number[] | null = null
  involvedCalls = 0
  involvedError: Error | null = null
  listInvolvedPulls = async () => {
    this.involvedCalls++
    if (this.involvedError) throw this.involvedError
    return new Set(this.involved ?? this.pulls.map(p => p.number))
  }
  listInvolvedRepos = async () => []

  viewer = async () => viewer
  repoInfo = async (repo: string) => ({ key: repo, canPush: true })
  budget = () => null
  fetchPushActivity = async (_repo: string, headRef: string) => {
    this.activityCalls.push(headRef)
    return []
  }

  signals: PrSignals | null = null
  signalCalls: string[] = []
  manySignalsCalls: string[][] = []
  manySignalsError: Error | null = null
  fetchManySignals = async (ids: string[]) => {
    this.manySignalsCalls.push(ids)
    if (this.manySignalsError) throw this.manySignalsError
    return this.signals ? ids.map(nodeId => ({ nodeId, signals: this.signals! })) : []
  }

  fetchSignals = async (nodeId: string) => {
    this.signalCalls.push(nodeId)
    return this.signals
  }

  fetchThreadStates = async (_repo: string, ids: string[]) => {
    this.sweepCalls.push(ids)
    return this.threadStates.filter(s => ids.includes(s.nodeId))
  }

  fetchPull = async () => null
  fetchCommit = async () => null
  renderMarkdown = async () => ''
  mentionableUsers = async () => []
  fetchPrFiles = async () => []
  fetchViewedFiles = async () => ({})
  setFileViewed = async () => {}
  replyToThread = async () => {}
  postReviewComment = async () => {}
  addReviewThread = async () => {}
  startPendingReview = async () => 'PRR'
  deletePendingReview = async () => {}
  addComment = async () => {}
  submitReview = async () => {}
  setThreadResolved = async (_id: string, resolved: boolean) => resolved
  setReaction = async () => []
  reactors = async () => ({})
  editMessage = async () => {}
  deleteMessage = async () => {}
  changePrState = async () => {}
  setPrTitle = async () => {}
  requestReviewers = async () => {}
  removeReviewRequests = async () => {}
  repoLabels = async () => []
  addLabels = async () => {}
  removeLabels = async () => {}
  fetchCheckDetails = async () => ({})
  uploadAttachment = async () => 'https://example.com/attachment.png'

  listOpenPulls = async (_repo: string, page: number, etag: string | null): Promise<PullIndexPage> => {
    this.listCalls.push({ page, etag })
    if (etag === this.etag) return { kind: 'not_modified' }
    const sorted = [...this.pulls].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    const start = (page - 1) * this.pageSize
    return {
      kind: 'page',
      pulls: sorted.slice(start, start + this.pageSize),
      etag: this.etag,
      hasNext: start + this.pageSize < sorted.length,
    }
  }

  findPullsByBranch = async () => []

  fetchPulls = async (_repo: string, ids: string[]) => {
    this.fetchCalls.push(ids)
    if (this.failOverSize !== null && ids.length > this.failOverSize) throw new HostError('server', '502')
    return [...this.pulls, ...this.closed]
      .filter(p => ids.includes(p.nodeId) && !this.dropped.has(p.nodeId))
      .map(p => snapshot(p, this.detail(p)))
  }
}

function setup(now = 0, onProgress?: (progress: SyncProgress) => void) {
  const host = new FakeHost()
  const store = new MemoryStore()
  const clock = { now }
  const engine = new SyncEngine({ host, store, viewer, now: () => clock.now, onProgress })
  return { host, store, engine, clock }
}

describe('SyncEngine', () => {
  it('fetches detail for everything on the first sync', async () => {
    const { host, engine, store } = setup()
    host.pulls = [pr(1), pr(2)]
    await engine.sync('o/r')
    expect(engine.all().every(s => s.detailUpdatedAt === 't1')).toBe(true)
    expect(store.snapshots.size).toBe(2)
  })

  it('makes no detail calls when the index reports no change', async () => {
    const { host, engine, clock } = setup(1)
    host.pulls = [pr(1)]
    await engine.sync('o/r')
    host.fetchCalls = []
    host.listCalls = []
    clock.now = 2
    const result = await engine.sync('o/r')
    expect(result.notModified).toBe(true)
    expect(host.listCalls).toEqual([{ page: 1, etag: 'e1' }])
    expect(host.fetchCalls).toEqual([])
  })

  it('only refetches PRs whose updatedAt moved', async () => {
    const { host, engine, clock } = setup(1)
    host.pulls = [pr(1), pr(2)]
    await engine.sync('o/r')
    host.fetchCalls = []
    host.etag = 'e2'
    host.pulls = [pr(1), pr(2, 't2')]
    clock.now = 2
    await engine.sync('o/r')
    expect(host.fetchCalls).toEqual([['n2']])
  })

  it('reports PRs whose head moved', async () => {
    const { host, engine, clock } = setup(1)
    host.pulls = [pr(1)]
    await engine.sync('o/r')
    host.etag = 'e2'
    host.pulls = [pr(1, 't2', { headOid: 'moved' })]
    clock.now = 2
    expect((await engine.sync('o/r')).pushed).toEqual(['o/r#1'])
  })

  it('batches detail fetches at 25', async () => {
    const { host, engine } = setup()
    host.pulls = Array.from({ length: 60 }, (_, i) => pr(i + 1))
    await engine.sync('o/r')
    expect(host.fetchCalls.map(c => c.length)).toEqual([25, 25, 10])
  })

  it('fetches the viewer’s PRs first', async () => {
    const { host, engine } = setup()
    host.pulls = [
      ...Array.from({ length: 30 }, (_, i) => pr(i + 1, 't9')),
      pr(100, 't1', { author: { login: 'me', kind: 'user' } }),
    ]
    await engine.sync('o/r')
    expect(host.fetchCalls[0]![0]).toBe('n100')
  })

  it('splits a batch in half when the host fails on it', async () => {
    const { host, engine } = setup()
    host.pulls = Array.from({ length: 8 }, (_, i) => pr(i + 1))
    host.failOverSize = 3
    await engine.sync('o/r')
    expect(engine.all().every(s => s.detailUpdatedAt !== null)).toBe(true)
    expect(host.fetchCalls[0]).toHaveLength(8)
    expect(host.fetchCalls.at(-1)!.length).toBeLessThanOrEqual(3)
  })

  it('gives up cleanly when even a single PR fails', async () => {
    const { host, engine } = setup()
    host.pulls = [pr(1)]
    host.failOverSize = 0
    await expect(engine.sync('o/r')).rejects.toThrow('502')
  })

  it('resumes unfinished detail fetches after a failure', async () => {
    const { host, engine, clock } = setup(1)
    host.pulls = [pr(1), pr(2)]
    host.failOverSize = 0
    await expect(engine.sync('o/r')).rejects.toThrow()
    host.failOverSize = null
    clock.now = 2
    await engine.sync('o/r')
    expect(engine.all().every(s => s.detailUpdatedAt === 't1')).toBe(true)
  })

  it('closes PRs that left the list and keeps their threads', async () => {
    const { host, engine, clock } = setup(1)
    host.pulls = [pr(1), pr(2)]
    await engine.sync('o/r')
    host.etag = 'e2'
    host.pulls = [pr(1, 't2')]
    clock.now = 2
    await engine.sync('o/r')
    expect(engine.all().find(s => s.pr.number === 2)!.pr.status).toBe('closed')
  })

  it('reads a PR once more when it leaves the list', async () => {
    const { host, engine, clock } = setup(1)
    host.pulls = [pr(1), pr(2)]
    await engine.sync('o/r')
    host.etag = 'e2'
    host.pulls = [pr(1, 't2')]
    host.closed = [pr(2, 't3', { status: 'closed', merged: true, closedAt: 't3', closedBy: anna })]
    clock.now = 2
    await engine.sync('o/r')
    expect(engine.all().find(s => s.pr.number === 2)!.pr).toMatchObject({ merged: true, closedBy: anna })

    host.fetchCalls = []
    host.etag = 'e3'
    clock.now = 3
    await engine.sync('o/r')
    expect(host.fetchCalls.flat()).not.toContain('n2')
  })

  it('reads the push activity of a PR that closes during a sync, as its last pushes may be new', async () => {
    const { host, engine, clock } = setup(1)
    host.pulls = [pr(1), pr(2)]
    await engine.sync('o/r')
    host.activityCalls = []
    host.etag = 'e2'
    host.pulls = [pr(1, 't2')]
    host.closed = [pr(2, 't3', { status: 'closed', merged: true, closedAt: 't3', headOid: 'h2b' })]
    clock.now = 2
    await engine.sync('o/r')
    expect(host.activityCalls).toEqual(['b2'])
    expect(engine.get('o/r#2')!.pushActivityHead).toBe('h2b')
  })

  it('reads a PR once more when it leaves the list after search stopped listing it', async () => {
    const { host, engine, clock } = setup(1)
    host.pulls = [pr(1), pr(2)]
    host.involved = [1, 2]
    await engine.sync('o/r')
    host.etag = 'e2'
    host.pulls = [pr(1, 't2')]
    host.involved = [1]
    host.closed = [pr(2, 't3', { status: 'closed', merged: true, closedAt: 't3', closedBy: anna })]
    clock.now = 1 + INVOLVED_CHECK_INTERVAL_MS
    await engine.sync('o/r')
    expect(engine.all().find(s => s.pr.number === 2)!.pr).toMatchObject({ merged: true, closedBy: anna })
  })

  it('reads a read PR that closed without its outcome once, as one closed before that was read', async () => {
    const { host, engine, store, clock } = setup(1)
    const closedUnread = snapshot(pr(2, 't1', { status: 'closed' }))
    store.snapshots.set(closedUnread.pr.key, closedUnread)
    await engine.load()
    host.pulls = [pr(1)]
    host.closed = [pr(2, 't3', { status: 'closed', merged: true, closedAt: 't3', closedBy: anna })]
    await engine.sync('o/r')
    expect(engine.get('o/r#2')!.pr).toMatchObject({ merged: true, closedBy: anna })
    // It closed before this sync, so its pushes were as read then.
    expect(host.activityCalls).not.toContain('b2')

    host.fetchCalls = []
    clock.now = 2
    await engine.sync('o/r')
    expect(host.fetchCalls.flat()).not.toContain('n2')
  })

  it('asks about a closed PR the host no longer returns once per session', async () => {
    const { host, engine, store, clock } = setup(1)
    const gone = snapshot(pr(2, 't1', { status: 'closed' }))
    store.snapshots.set(gone.pr.key, gone)
    await engine.load()
    host.pulls = [pr(1)]
    await engine.sync('o/r')
    expect(host.fetchCalls.flat()).toContain('n2')

    host.fetchCalls = []
    host.etag = 'e2'
    host.pulls = [pr(1, 't2')]
    clock.now = 2
    await engine.sync('o/r')
    expect(host.fetchCalls.flat()).not.toContain('n2')
  })

  it('does not retry forever on a PR the host stopped returning', async () => {
    const { host, engine, clock } = setup(1)
    host.pulls = [pr(1)]
    host.dropped.add('n1')
    await engine.sync('o/r')
    expect(engine.all()[0]!.pr.status).toBe('closed')
    host.fetchCalls = []
    clock.now = 2
    await engine.sync('o/r')
    expect(host.fetchCalls).toEqual([])
  })

  it('walks every page on a full walk and stops early otherwise', async () => {
    const { host, engine, clock } = setup(1)
    host.pageSize = 2
    host.pulls = [pr(1, 't1'), pr(2, 't2'), pr(3, 't3'), pr(4, 't4'), pr(5, 't5')]
    await engine.sync('o/r')
    expect(host.listCalls.map(c => c.page)).toEqual([1, 2, 3])

    host.listCalls = []
    host.etag = 'e2'
    host.pulls = [pr(1, 't1'), pr(2, 't2'), pr(3, 't3'), pr(4, 't4'), pr(5, 't9')]
    clock.now = 2
    await engine.sync('o/r')
    expect(host.listCalls.map(c => c.page)).toEqual([1])

    host.listCalls = []
    clock.now = 2 + 16 * 60_000
    await engine.sync('o/r')
    expect(host.listCalls.map(c => c.page)).toEqual([1, 2, 3])
  })

  it('joins a sync that is already running', async () => {
    const { host, engine } = setup()
    host.pulls = [pr(1)]
    await Promise.all([engine.sync('o/r'), engine.sync('o/r')])
    expect(host.fetchCalls).toHaveLength(1)
  })

  it('loads the cache without touching the host', async () => {
    const { host, engine, store } = setup()
    await store.putSnapshots([snapshot(pr(1))])
    await engine.load()
    expect(engine.all()).toHaveLength(1)
    expect(host.listCalls).toEqual([])
  })

  it('only fetches push activity when the head changed', async () => {
    const { host, engine, clock } = setup(1)
    const thread = { kind: 'code' } as PullSnapshot['threads'][number]
    host.detail = () => ({ threads: [thread] })
    host.pulls = [pr(1)]
    await engine.sync('o/r')
    expect(host.activityCalls).toEqual(['b1'])

    host.etag = 'e2'
    host.pulls = [pr(1, 't2')]
    clock.now = 2
    await engine.sync('o/r')
    expect(host.activityCalls).toEqual(['b1'])

    host.etag = 'e3'
    host.pulls = [pr(1, 't3', { headOid: 'moved' })]
    clock.now = 3
    await engine.sync('o/r')
    expect(host.activityCalls).toEqual(['b1', 'b1'])
  })

  it('syncing a PR without code threads fetches its push activity', async () => {
    const { host, engine } = setup()
    host.pulls = [pr(1)]
    host.involved = [1]
    await engine.sync('o/r')
    expect(host.activityCalls).toEqual(['b1'])
    expect(engine.get('o/r#1')!.pushActivityHead).toBe('h1')
  })

  it('opening it again on the same head fetches nothing', async () => {
    const { host, engine } = setup()
    host.pulls = [pr(1)]
    host.involved = [1]
    await engine.sync('o/r')
    await engine.open('o/r#1')
    await engine.open('o/r#1')
    expect(host.activityCalls).toEqual(['b1'])
  })

  it("an opened PR's next head fetches activity on sync", async () => {
    const { host, engine, clock } = setup(1)
    host.pulls = [pr(1)]
    host.involved = [1]
    await engine.sync('o/r')
    await engine.open('o/r#1')

    host.etag = 'e2'
    host.pulls = [pr(1, 't2', { headOid: 'moved' })]
    clock.now = 2
    await engine.sync('o/r')
    expect(host.activityCalls).toEqual(['b1', 'b1'])
  })

  it('keeps going when push activity is unavailable', async () => {
    const { host, engine } = setup()
    host.detail = () => ({ threads: [{ kind: 'code' } as PullSnapshot['threads'][number]] })
    host.fetchPushActivity = async () => {
      throw new HostError('not_found', 'nope')
    }
    host.pulls = [pr(1)]
    await engine.sync('o/r')
    expect(engine.all()[0]!.detailUpdatedAt).toBe('t1')
  })

  it("asks for a batch's push activity four PRs at a time", async () => {
    const { host, engine } = setup()
    let asking = 0
    let mostAtOnce = 0
    host.fetchPushActivity = async () => {
      asking++
      mostAtOnce = Math.max(mostAtOnce, asking)
      await new Promise(resolve => setTimeout(resolve, 0))
      asking--
      return []
    }
    host.pulls = [pr(1), pr(2), pr(3), pr(4), pr(5), pr(6)]
    await engine.sync('o/r')
    expect(mostAtOnce).toBe(4)
    expect(engine.all().every(s => s.pushActivityHead === s.pr.headOid)).toBe(true)
  })

  it('asks for no more push activity once a rate limit stops the sync', async () => {
    const { host, engine } = setup()
    let calls = 0
    host.fetchPushActivity = async () => {
      const call = ++calls
      await new Promise(resolve => setTimeout(resolve, 0))
      if (call === 1) throw new HostError('rate_limited', 'slow down')
      return []
    }
    host.pulls = [1, 2, 3, 4, 5, 6, 7, 8].map(n => pr(n))
    await expect(engine.sync('o/r')).rejects.toThrow('slow down')
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(calls).toBeLessThan(8)
  })

  it('stops on a rate limit from push activity', async () => {
    const { host, engine } = setup()
    host.fetchPushActivity = async (_repo, headRef) => {
      if (headRef === 'b2') throw new HostError('rate_limited', 'slow down')
      return []
    }
    host.pulls = [pr(1), pr(2)]
    await expect(engine.sync('o/r')).rejects.toThrow('slow down')
  })

  describe('thread state sweep', () => {
    const code = (id: string, isResolved = false) =>
      ({
        key: `o/r#1:t:${id}`,
        kind: 'code',
        remoteId: id,
        isResolved,
        isOutdated: false,
      }) as PullSnapshot['threads'][number]

    it('picks up a resolve even when the index reports no change', async () => {
      const { host, engine, clock } = setup(1)
      host.detail = () => ({ threads: [code('T1')] })
      host.pulls = [pr(1)]
      await engine.sync('o/r')
      expect(engine.all()[0]!.threads[0]!.isResolved).toBe(false)

      host.threadStates = [{ nodeId: 'n1', threads: [{ remoteId: 'T1', isResolved: true, isOutdated: false }] }]
      clock.now = 1 + 5 * 60_000
      const result = await engine.sync('o/r')

      expect(result.notModified).toBe(true)
      expect(engine.all()[0]!.threads[0]!.isResolved).toBe(true)
    })

    it('waits five minutes between sweeps', async () => {
      const { host, engine, clock } = setup(1)
      host.detail = () => ({ threads: [code('T1')] })
      host.pulls = [pr(1)]
      await engine.sync('o/r')
      host.sweepCalls = []
      clock.now = 1 + 4 * 60_000
      await engine.sync('o/r')
      expect(host.sweepCalls).toEqual([])
      clock.now = 1 + 5 * 60_000
      await engine.sync('o/r')
      expect(host.sweepCalls).toEqual([['n1']])
    })

    it('runs at once after being expired', async () => {
      const { host, engine } = setup(1)
      host.detail = () => ({ threads: [code('T1')] })
      host.pulls = [pr(1)]
      await engine.sync('o/r')
      host.sweepCalls = []
      await engine.sync('o/r')
      expect(host.sweepCalls).toEqual([])

      const involvedBefore = host.involvedCalls
      engine.expireSweeps('o/r')
      await engine.sync('o/r')
      expect(host.sweepCalls).toEqual([['n1']])
      expect(host.involvedCalls).toBe(involvedBefore + 1)
    })

    it('skips PRs with no code threads and costs nothing without any', async () => {
      const { host, engine } = setup(1)
      host.pulls = [pr(1)]
      await engine.sync('o/r')
      expect(host.sweepCalls).toEqual([])
    })

    it('notifies and saves only when a flag changed', async () => {
      const host = new FakeHost()
      const store = new MemoryStore()
      let notified = 0
      const clock = { now: 1 }
      const engine = new SyncEngine({
        host,
        store,
        viewer,
        now: () => clock.now,
        onChange: () => {
          notified++
        },
      })
      host.detail = () => ({ threads: [code('T1')] })
      host.pulls = [pr(1)]
      await engine.sync('o/r')

      notified = 0
      host.threadStates = [{ nodeId: 'n1', threads: [{ remoteId: 'T1', isResolved: false, isOutdated: false }] }]
      clock.now = 1 + 5 * 60_000
      await engine.sync('o/r')
      expect(notified).toBe(0)

      host.threadStates = [{ nodeId: 'n1', threads: [{ remoteId: 'T1', isResolved: true, isOutdated: false }] }]
      clock.now = 1 + 10 * 60_000
      await engine.sync('o/r')
      expect(notified).toBe(1)
      expect(store.snapshots.get('o/r#1')!.threads[0]!.isResolved).toBe(true)
    })
  })
})

describe('fetching only what the viewer is involved in', () => {
  const fetched = (host: FakeHost) => host.fetchCalls.flat().sort()

  it('lists every open PR, and fetches threads only for involved ones', async () => {
    const { host, engine } = setup()
    host.pulls = [pr(1), pr(2), pr(3)]
    host.involved = [2]
    await engine.sync('o/r')
    expect(
      engine
        .all()
        .map(s => s.pr.number)
        .sort(),
    ).toEqual([1, 2, 3])
    expect(fetched(host)).toEqual(['n2'])
  })

  it.each([
    ['wrote it', { author: { login: 'me', kind: 'user' as const } }],
    ['was asked to review', { reviewRequests: [{ kind: 'user' as const, login: 'me' }] }],
    ['was assigned', { assignees: ['me'] }],
  ])('fetches a PR the viewer %s, without waiting for search to catch up', async (_, extra) => {
    const { host, engine } = setup()
    host.pulls = [pr(1), pr(2, 't1', extra)]
    host.involved = []
    await engine.sync('o/r')
    expect(fetched(host)).toEqual(['n2'])
  })

  it('leaves an uninvolved PR alone when it changes, but asks search again', async () => {
    const { host, engine, clock } = setup(1)
    host.pulls = [pr(1)]
    host.involved = []
    await engine.sync('o/r')
    expect(host.involvedCalls).toBe(1)

    host.etag = 'e2'
    host.pulls = [pr(1, 't2')]
    clock.now = 2
    await engine.sync('o/r')
    expect(host.fetchCalls).toEqual([])
    expect(host.involvedCalls).toBe(2)
  })

  it('fetches a PR as soon as search says the viewer was pulled in', async () => {
    const { host, engine, clock } = setup(1)
    host.pulls = [pr(1)]
    host.involved = []
    await engine.sync('o/r')

    host.etag = 'e2'
    host.pulls = [pr(1, 't2')]
    host.involved = [1]
    clock.now = 2
    await engine.sync('o/r')
    expect(fetched(host)).toEqual(['n1'])
  })

  it("doesn't search again for activity on a PR it already follows", async () => {
    const { host, engine, clock } = setup(1)
    host.pulls = [pr(1)]
    host.involved = [1]
    await engine.sync('o/r')

    host.etag = 'e2'
    host.pulls = [pr(1, 't2')]
    clock.now = 2
    await engine.sync('o/r')
    expect(host.involvedCalls).toBe(1)
    expect(host.fetchCalls.flat()).toEqual(['n1', 'n1'])
  })

  it('checks search now and then when nothing has changed, since it can lag', async () => {
    const { host, engine, clock } = setup(1)
    host.pulls = [pr(1)]
    host.involved = []
    await engine.sync('o/r')
    clock.now = 2
    await engine.sync('o/r')
    expect(host.involvedCalls).toBe(1)

    host.involved = [1]
    clock.now = 1 + INVOLVED_CHECK_INTERVAL_MS
    await engine.sync('o/r')
    expect(host.involvedCalls).toBe(2)
    expect(fetched(host)).toEqual(['n1'])
  })

  it('carries on when search fails, and tries again on the next poll', async () => {
    const { host, engine, clock } = setup(1)
    host.pulls = [pr(1), pr(2, 't1', { author: { login: 'me', kind: 'user' } })]
    host.involvedError = new HostError('server', 'boom')
    await engine.sync('o/r')
    expect(fetched(host)).toEqual(['n2'])

    host.involvedError = null
    host.involved = [1]
    clock.now = 2
    await engine.sync('o/r')
    expect(fetched(host)).toEqual(['n1', 'n2'])
  })

  it('stops on auth and rate limit errors from search', async () => {
    const { host, engine } = setup()
    host.pulls = [pr(1)]
    host.involvedError = new HostError('rate_limited', 'slow down')
    await expect(engine.sync('o/r')).rejects.toThrow('slow down')
  })

  describe('opening a PR', () => {
    it('loads it, and keeps it fresh from then on', async () => {
      const { host, engine, clock } = setup(1)
      host.pulls = [pr(1), pr(2)]
      host.involved = []
      await engine.sync('o/r')

      await engine.open('o/r#1')
      expect(fetched(host)).toEqual(['n1'])
      expect(engine.all().find(s => s.pr.number === 1)?.followed).toBe(true)

      host.etag = 'e2'
      host.pulls = [pr(1, 't2'), pr(2, 't2')]
      clock.now = 2
      await engine.sync('o/r')
      expect(host.fetchCalls.flat()).toEqual(['n1', 'n1'])
    })

    it('remembers across a restart', async () => {
      const { host, store, engine } = setup()
      host.pulls = [pr(1)]
      host.involved = []
      await engine.sync('o/r')
      await engine.open('o/r#1')

      const restarted = new SyncEngine({ host, store, viewer })
      await restarted.load()
      expect(restarted.all()[0]?.followed).toBe(true)
    })

    it("fetches nothing when it's already current", async () => {
      const { host, engine } = setup()
      host.pulls = [pr(1)]
      host.involved = [1]
      await engine.sync('o/r')
      host.fetchCalls = []
      await engine.open('o/r#1')
      expect(host.fetchCalls).toEqual([])
    })

    it('reads a merged PR whose details were never read', async () => {
      const { host, store, engine } = setup()
      const merged = pr(1, 't1', { status: 'closed', merged: true })
      host.pulls = [merged]
      await store.putSnapshots([snapshot(merged, { detailUpdatedAt: null })])
      await engine.load()

      await engine.open('o/r#1')
      expect(fetched(host)).toEqual(['n1'])
    })

    it("doesn't read a merged PR again when its details are current", async () => {
      const { host, store, engine } = setup()
      const merged = pr(1, 't1', { status: 'closed', merged: true })
      host.pulls = [merged]
      await store.putSnapshots([snapshot(merged)])
      await engine.load()

      await engine.open('o/r#1')
      expect(host.fetchCalls).toEqual([])
    })

    it("does nothing for a PR it doesn't know", async () => {
      const { host, engine } = setup()
      await engine.open('o/r#404')
      expect(host.fetchCalls).toEqual([])
    })
  })

  describe('opening several PRs, as a stack', () => {
    it('loads them in one batch, and keeps them fresh from then on', async () => {
      const { host, engine } = setup(1)
      host.pulls = [pr(1), pr(2), pr(3)]
      host.involved = []
      await engine.sync('o/r')

      await engine.openMany('o/r', ['o/r#1', 'o/r#2', 'o/r#404'])
      expect(host.fetchCalls).toEqual([['n1', 'n2']])
      expect(
        engine
          .all()
          .filter(s => s.followed)
          .map(s => s.pr.number)
          .sort(),
      ).toEqual([1, 2])
    })

    it('reads again the PRs saved before base changes were read, as opening one does', async () => {
      const { host, store, engine } = setup(1)
      host.pulls = [pr(1), pr(2)]
      // Both current by `updatedAt`, but #1 was saved before base changes were read.
      await store.putSnapshots([snapshot(pr(1)), snapshot(pr(2), { baseChanges: [] })])
      await engine.load()

      await engine.openMany('o/r', ['o/r#1', 'o/r#2'])
      expect(host.fetchCalls).toEqual([['n1']])
    })

    it('reads a merged PR whose details were never read', async () => {
      const { host, store, engine } = setup(1)
      const merged = pr(1, 't1', { status: 'closed', merged: true })
      host.pulls = [merged, pr(2)]
      await store.putSnapshots([snapshot(merged, { detailUpdatedAt: null }), snapshot(pr(2), { baseChanges: [] })])
      await engine.load()

      await engine.openMany('o/r', ['o/r#1', 'o/r#2'])
      expect(host.fetchCalls).toEqual([['n1']])
    })

    it('reads signals only where none are known yet', async () => {
      const { host, engine } = setup(1)
      host.pulls = [pr(1), { ...pr(2), signals }]
      host.signals = signals
      await engine.sync('o/r')
      host.fetchCalls = []

      await engine.openMany('o/r', ['o/r#1', 'o/r#2'])
      expect(host.fetchCalls).toEqual([])
      expect(host.manySignalsCalls).toEqual([['n1']])
      expect(engine.all().find(s => s.pr.number === 1)!.pr.signals).toEqual(signals)
    })
  })
})

describe('patchSignals', () => {
  it('returns null when nothing differs', () => {
    expect(patchSignals(snapshot({ ...pr(1), signals }), { ...signals })).toBeNull()
  })

  it('replaces the signals when they differ', () => {
    const patched = patchSignals(snapshot(pr(1)), signals)
    expect(patched!.pr.signals).toEqual(signals)
  })
})

describe('sweepSignals', () => {
  const someoneElse = { author: { login: 'anna', kind: 'user' as const } }

  it('reads the PRs the viewer has a part in, and not the rest', async () => {
    const { host, engine } = setup(1)
    host.pulls = [pr(1), { ...pr(2), ...someoneElse }]
    host.involved = [1]
    host.signals = signals
    await engine.sync('o/r')

    await engine.sweepSignals('o/r')

    expect(host.manySignalsCalls).toEqual([['n1']])
    expect(engine.all().find(s => s.pr.number === 1)!.pr.signals).toEqual(signals)
    expect(engine.all().find(s => s.pr.number === 2)!.pr.signals).toBeNull()
  })

  it('reads a PR once the viewer has opened it', async () => {
    const { host, engine, clock } = setup(1)
    host.pulls = [{ ...pr(2), ...someoneElse }]
    host.involved = []
    await engine.sync('o/r')
    await engine.open('o/r#2')

    clock.now = 1 + 5 * 60_000
    await engine.sweepSignals('o/r')

    expect(host.manySignalsCalls).toEqual([['n2']])
  })

  it('waits five minutes between sweeps', async () => {
    const { host, engine, clock } = setup(1)
    host.pulls = [pr(1)]
    await engine.sync('o/r')
    await engine.sweepSignals('o/r')
    clock.now = 1 + 4 * 60_000
    await engine.sweepSignals('o/r')
    expect(host.manySignalsCalls).toHaveLength(1)
    clock.now = 1 + 5 * 60_000
    await engine.sweepSignals('o/r')
    expect(host.manySignalsCalls).toHaveLength(2)
  })

  it('reads in batches of 25', async () => {
    const { host, engine } = setup(1)
    host.pulls = Array.from({ length: 30 }, (_, i) => pr(i + 1))
    await engine.sync('o/r')
    await engine.sweepSignals('o/r')
    expect(host.manySignalsCalls.map(ids => ids.length)).toEqual([25, 5])
  })

  it('joins a sweep that is already running', async () => {
    const { host, engine } = setup(1)
    host.pulls = [pr(1)]
    await engine.sync('o/r')
    await Promise.all([engine.sweepSignals('o/r'), engine.sweepSignals('o/r')])
    expect(host.manySignalsCalls).toHaveLength(1)
  })

  it('saves and announces only what changed', async () => {
    const host = new FakeHost()
    const store = new MemoryStore()
    const clock = { now: 1 }
    let changes: string[] = []
    const engine = new SyncEngine({
      host,
      store,
      viewer,
      now: () => clock.now,
      onChange: c => changes.push(...c.map(s => s.pr.key)),
    })
    host.pulls = [pr(1)]
    host.signals = signals
    await engine.sync('o/r')
    changes = []

    await engine.sweepSignals('o/r')
    expect(changes).toEqual(['o/r#1'])
    expect(store.snapshots.get('o/r#1')!.pr.signals).toEqual(signals)

    changes = []
    clock.now += 5 * 60_000
    await engine.sweepSignals('o/r')
    expect(changes).toEqual([])
  })

  it('keeps what a refresh changed on the PR while it was reading', async () => {
    const { host, engine } = setup(1)
    const thread = {
      key: 'o/r#1:t:T1',
      kind: 'code',
      remoteId: 'T1',
      isResolved: false,
    } as PullSnapshot['threads'][number]
    host.detail = () => ({ threads: [thread] })
    host.pulls = [pr(1)]
    await engine.sync('o/r')
    host.signals = signals
    const read = host.fetchManySignals
    host.fetchManySignals = async ids => {
      host.detail = () => ({ threads: [{ ...thread, isResolved: true }] })
      await engine.refresh('o/r#1')
      return read(ids)
    }

    await engine.sweepSignals('o/r')

    expect(engine.all()[0]!.pr.signals).toEqual(signals)
    expect(engine.all()[0]!.threads[0]!.isResolved).toBe(true)
  })

  it('doesn’t try again right after a failure', async () => {
    const { host, engine, clock } = setup(1)
    host.pulls = [pr(1)]
    await engine.sync('o/r')
    host.manySignalsError = new HostError('server', '502')

    await expect(engine.sweepSignals('o/r')).rejects.toThrow('502')
    clock.now = 1 + 60_000
    await engine.sweepSignals('o/r')
    expect(host.manySignalsCalls).toHaveLength(1)

    host.manySignalsError = null
    clock.now = 1 + 5 * 60_000
    await engine.sweepSignals('o/r')
    expect(host.manySignalsCalls).toHaveLength(2)
  })

  it('runs at once after being expired', async () => {
    const { host, engine } = setup(1)
    host.pulls = [pr(1)]
    await engine.sync('o/r')
    await engine.sweepSignals('o/r')
    await engine.sweepSignals('o/r')
    expect(host.manySignalsCalls).toHaveLength(1)

    engine.expireSweeps('o/r')
    await engine.sweepSignals('o/r')
    expect(host.manySignalsCalls).toHaveLength(2)
  })

  it('never runs as part of a sync, which it would slow down', async () => {
    const { host, engine } = setup(1)
    host.pulls = [pr(1)]
    await engine.sync('o/r')
    expect(host.manySignalsCalls).toEqual([])
  })
})

describe('initial sync progress', () => {
  it('reports listing, threads in batches of 10, checks, then done', async () => {
    const seen: SyncProgress[] = []
    const { host, engine } = setup(0, p => seen.push(p))
    host.pulls = Array.from({ length: 23 }, (_, i) => pr(i + 1))
    await engine.sync('o/r', { initial: true })
    expect(host.fetchCalls.map(ids => ids.length)).toEqual([10, 10, 3])
    expect(seen.map(p => p.stage)).toEqual([
      'listing',
      'threads',
      'threads',
      'threads',
      'threads',
      'checks',
      'checks',
      'done',
    ])
    expect(seen.filter(p => p.stage === 'threads').map(p => [p.done, p.total])).toEqual([
      [0, 23],
      [10, 23],
      [20, 23],
      [23, 23],
    ])
  })

  it('a regular sync keeps batches of 25 and reports no checks or done', async () => {
    const seen: SyncProgress[] = []
    const { host, engine } = setup(0, p => seen.push(p))
    host.pulls = Array.from({ length: 30 }, (_, i) => pr(i + 1))
    await engine.sync('o/r')
    expect(host.fetchCalls.map(ids => ids.length)).toEqual([25, 5])
    expect(seen.some(p => p.stage === 'checks' || p.stage === 'done')).toBe(false)
  })

  it('reaches done when no PR involves the viewer', async () => {
    const seen: SyncProgress[] = []
    const { host, engine } = setup(0, p => seen.push(p))
    host.pulls = [pr(1, 't1', { author: { login: 'anna', kind: 'user' } })]
    host.involved = []
    await engine.sync('o/r', { initial: true })
    expect(seen.at(-1)).toEqual({ repo: 'o/r', stage: 'done', done: 0, total: 0 })
  })

  it('a failing checks read still ends in done', async () => {
    const seen: SyncProgress[] = []
    const { host, engine } = setup(0, p => seen.push(p))
    host.pulls = [pr(1)]
    host.manySignalsError = new HostError('rate_limited', 'slow down')
    await engine.sync('o/r', { initial: true })
    expect(seen.at(-1)?.stage).toBe('done')
  })
})

describe('signals across index updates', () => {
  const known = {
    reviewDecision: 'approved',
    mergeable: 'mergeable',
    checks: { state: 'success', total: 1, passed: 1, failed: 0, cancelled: 0, pending: 0 },
  } as const

  async function syncedWith(next: Partial<PullRequest>) {
    const { host, engine } = setup(1)
    host.involved = []
    const other = { login: 'someone', kind: 'user' } as const
    host.pulls = [{ ...pr(1), author: other, signals: known }]
    await engine.sync('o/r')
    // The list endpoint never has signals.
    host.pulls = [{ ...pr(1), author: other, signals: null, updatedAt: 'later', ...next }]
    host.etag = 'changed'
    await engine.sync('o/r')
    return engine.all()[0]!.pr.signals
  }

  it('survive an update to the same commit', async () => {
    expect(await syncedWith({})).toEqual(known)
  })

  it("survive a detail fetch, which doesn't have them", async () => {
    const { host, engine } = setup(1)
    host.pulls = [pr(1, 't1')]
    await engine.sync('o/r')
    host.signals = known
    await engine.refreshSignals('o/r#1')

    host.pulls = [pr(1, 't2')]
    host.etag = 'changed'
    await engine.sync('o/r')

    expect(host.fetchCalls.flat().filter(id => id === 'n1')).toHaveLength(2)
    expect(engine.all()[0]!.pr.signals).toEqual(known)
  })

  it('forget checks and conflicts when the head moves, but not the review', async () => {
    expect(await syncedWith({ headOid: 'moved' })).toEqual({
      reviewDecision: 'approved',
      mergeable: 'unknown',
      checks: null,
    })
  })
})

describe('refreshSignals', () => {
  it('updates the PR, saves it and tells the UI', async () => {
    const host = new FakeHost()
    const store = new MemoryStore()
    const changed: string[] = []
    const engine = new SyncEngine({ host, store, viewer, onChange: c => changed.push(...c.map(s => s.pr.key)) })
    host.pulls = [pr(1)]
    await engine.sync('o/r')
    changed.length = 0

    host.signals = signals
    await engine.refreshSignals('o/r#1')

    expect(engine.all()[0]!.pr.signals).toEqual(signals)
    expect(store.snapshots.get('o/r#1')!.pr.signals).toEqual(signals)
    expect(changed).toEqual(['o/r#1'])
  })

  it('stays quiet when nothing changed', async () => {
    const host = new FakeHost()
    let notified = 0
    const engine = new SyncEngine({
      host,
      store: new MemoryStore(),
      viewer,
      onChange: () => {
        notified++
      },
    })
    host.pulls = [pr(1, 't1', { signals })]
    await engine.sync('o/r')
    notified = 0

    host.signals = { ...signals }
    await engine.refreshSignals('o/r#1')

    expect(notified).toBe(0)
  })

  it("works before the PR's details have been fetched", async () => {
    const { host, engine } = setup(1)
    host.involved = []
    host.pulls = [{ ...pr(1), author: { login: 'someone', kind: 'user' } }]
    await engine.sync('o/r')

    host.signals = signals
    await engine.refreshSignals('o/r#1')

    expect(engine.all()[0]!.pr.signals).toEqual(signals)
  })

  it('leaves a closed PR alone, and survives one that has gone', async () => {
    const { host, engine } = setup(1)
    host.pulls = [pr(1)]
    await engine.sync('o/r')

    host.signalCalls = []
    host.pulls = []
    host.etag = 'changed'
    await engine.sync('o/r')
    await engine.refreshSignals('o/r#1')
    expect(host.signalCalls).toEqual([])

    await expect(engine.refreshSignals('o/r#unknown')).resolves.toBeUndefined()
  })

  it("isn't something opening a PR waits on or fails from", async () => {
    const { host, engine } = setup(1)
    host.pulls = [pr(1)]
    await engine.sync('o/r')
    host.signalCalls = []
    await engine.open('o/r#1')
    expect(host.signalCalls).toEqual([])
  })
})

describe('patchThreadStates', () => {
  const thread = (extra = {}) =>
    ({
      key: 'k',
      kind: 'code',
      remoteId: 'T',
      isResolved: false,
      isOutdated: false,
      ...extra,
    }) as PullSnapshot['threads'][number]

  it('returns null when nothing differs', () => {
    expect(
      patchThreadStates(snapshot(pr(1), { threads: [thread()] }), [
        { remoteId: 'T', isResolved: false, isOutdated: false },
      ]),
    ).toBeNull()
  })

  it('patches only the flags', () => {
    const patched = patchThreadStates(snapshot(pr(1), { threads: [thread()] }), [
      { remoteId: 'T', isResolved: true, isOutdated: true },
    ])
    expect(patched!.threads[0]).toMatchObject({ key: 'k', isResolved: true, isOutdated: true })
  })

  it('ignores threads it wasn’t told about and non-code threads', () => {
    const main = thread({ kind: 'main', remoteId: 'T' })
    expect(
      patchThreadStates(snapshot(pr(1), { threads: [main] }), [{ remoteId: 'T', isResolved: true, isOutdated: false }]),
    ).toBeNull()
    expect(patchThreadStates(snapshot(pr(1), { threads: [thread()] }), [])).toBeNull()
  })
})
