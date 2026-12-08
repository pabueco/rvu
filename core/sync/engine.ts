import { outcomeUnknown } from '../domain/prStatus'
import { deriveRole, ROLE_ORDER } from '../domain/roles'
import {
  detailsBehind,
  needsDetail,
  type PrSignals,
  type PullRequest,
  type PullSnapshot,
  type Viewer,
} from '../domain/types'
import { diffIndex } from './diffIndex'
import { HostError, type HostAdapter, type PullThreadStates, type Store } from './interfaces'
import { buildPushEvents, wantsPushActivity } from './pushes'
import {
  FULL_WALK_INTERVAL_MS,
  INVOLVED_CHECK_INTERVAL_MS,
  SIGNALS_SWEEP_INTERVAL_MS,
  THREAD_SWEEP_INTERVAL_MS,
} from './schedule'

const BATCH_SIZE = 25
/** Smaller batches move a first sync's progress bar every few seconds. */
const INITIAL_BATCH_SIZE = 10
const SWEEP_BATCH_SIZE = 100
const SIGNALS_BATCH_SIZE = 25
/** GitHub asks for requests one at a time, and bursts can trip its secondary rate limits. */
const PUSH_ACTIVITY_AT_ONCE = 4

export type SyncStage = 'listing' | 'threads' | 'checks' | 'done'

export interface SyncProgress {
  repo: string
  stage: SyncStage
  /** PRs listed so far, or PRs whose threads or checks have been read. */
  done: number
  /** Unknown while listing. */
  total: number | null
}

export interface SyncResult {
  repo: string
  notModified: boolean
  /** PRs whose head commit moved during this sync. */
  pushed: string[]
}

export interface EngineOptions {
  host: HostAdapter
  store: Store
  viewer: Viewer
  now?: () => number
  /** Called whenever snapshots change, so the UI can re-derive. */
  onChange?: (changed: PullSnapshot[]) => void
  onProgress?: (progress: SyncProgress) => void
}

/** Returns a new snapshot if any flag differs, otherwise null. */
export function patchThreadStates(s: PullSnapshot, states: PullThreadStates['threads']): PullSnapshot | null {
  const byId = new Map(states.map(t => [t.remoteId, t]))
  const threads = s.threads.map(thread => {
    const state = thread.kind === 'code' && thread.remoteId ? byId.get(thread.remoteId) : undefined
    if (!state || (state.isResolved === thread.isResolved && state.isOutdated === thread.isOutdated)) return thread
    return { ...thread, isResolved: state.isResolved, isOutdated: state.isOutdated }
  })
  return threads.some((thread, i) => thread !== s.threads[i]) ? { ...s, threads } : null
}

/** Returns a new snapshot if the signals differ, otherwise null. */
export function patchSignals(s: PullSnapshot, signals: PrSignals): PullSnapshot | null {
  if (JSON.stringify(s.pr.signals) === JSON.stringify(signals)) return null
  return { ...s, pr: { ...s.pr, signals } }
}

/** Checks and conflicts belong to a commit, so a new head makes them unknown again. */
function carriedSignals(prior: PullRequest, next: PullRequest): PrSignals | null {
  if (!prior.signals || prior.headOid === next.headOid) return prior.signals
  return { ...prior.signals, checks: null, mergeable: 'unknown' }
}

/**
 * Details saved before base changes were read also lack reviews' commits, which re-review starts
 * from, and GitHub's `updatedAt` won't ask for them again until the PR changes.
 */
function readBeforeBaseChanges(s: PullSnapshot): boolean {
  return s.pr.status === 'open' && s.baseChanges === undefined
}

/**
 * Opening a PR reads it again when its details are behind GitHub's `updatedAt`, or it was saved
 * before base changes were read. Unlike sweeps, this covers merged and closed PRs too, as ones
 * found by branch or never involved have no details yet.
 */
const readsAgainOnOpen = (s: PullSnapshot) => detailsBehind(s) || readBeforeBaseChanges(s)

/** Runs sync against the two interfaces. Knows nothing about GitHub or SQL. */
export class SyncEngine {
  private readonly snapshots = new Map<string, PullSnapshot>()
  /** PRs the viewer opened this session, whose push activity is always read. */
  private readonly opened = new Set<string>()
  /** Closed PRs read for their outcome this session, so one the host no longer returns is asked about once. */
  private readonly outcomesAsked = new Set<string>()
  /** PRs that left the open list, until their outcome is read, which reads their last pushes too. */
  private readonly closingNow = new Set<string>()
  private readonly running = new Map<string, Promise<SyncResult>>()
  private readonly lastSweepAt = new Map<string, number>()
  private readonly lastSignalsSweepAt = new Map<string, number>()
  private readonly sweepingSignals = new Map<string, Promise<void>>()
  /** PR numbers the host says involve the viewer. */
  private readonly involved = new Map<string, Set<number>>()
  private readonly lastInvolvedAt = new Map<string, number>()
  private readonly now: () => number

  constructor(private readonly options: EngineOptions) {
    this.now = options.now ?? Date.now
  }

  /** Seeds from the local cache. Call once before the first sync. */
  async load(): Promise<PullSnapshot[]> {
    const loaded = await this.options.store.loadSnapshots()
    for (const s of loaded) this.snapshots.set(s.pr.key, s)
    return loaded
  }

  all(): PullSnapshot[] {
    return [...this.snapshots.values()]
  }

  /** GitHub's copy of the PR, as last read. */
  get(prKey: string): PullSnapshot | undefined {
    return this.snapshots.get(prKey)
  }

  forget(repo: string) {
    for (const [key, s] of this.snapshots) {
      if (s.pr.repo === repo) this.snapshots.delete(key)
    }
  }

  /**
   * Refetches one PR now, rather than waiting for the index. `updatedAt` lags a
   * few seconds behind a change, while the change itself is readable at once.
   */
  async refresh(prKey: string): Promise<PullSnapshot | null> {
    const prior = this.snapshots.get(prKey)
    if (!prior) return null
    const [fetched] = await this.options.host.fetchPulls(prior.pr.repo, [prior.pr.nodeId])
    if (!fetched) return null
    const [merged] = await this.withPushes(prior.pr.repo, [fetched])
    this.snapshots.set(prKey, merged!)
    await this.options.store.putSnapshots([merged!])
    this.options.onChange?.([merged!])
    return merged!
  }

  /**
   * The viewer opened a PR they may not be involved in, so it needs its details
   * now, and it stays fresh from here on. That's also what lets a draft on it send.
   */
  async open(prKey: string) {
    const prior = this.snapshots.get(prKey)
    if (!prior) return
    this.opened.add(prKey)
    let current = prior
    if (!this.wantsDetail(prior)) {
      current = { ...prior, followed: true }
      this.snapshots.set(prKey, current)
      await this.options.store.putSnapshots([current])
    }
    if (readsAgainOnOpen(current)) {
      await this.refresh(prKey)
    } else if (current.pushActivityHead !== current.pr.headOid) {
      const [withActivity] = await this.withPushes(current.pr.repo, [current])
      this.snapshots.set(prKey, withActivity!)
      await this.options.store.putSnapshots([withActivity!])
      this.options.onChange?.([withActivity!])
    }
  }

  /**
   * Opens a repo's PRs together, as a stack is shown: each loads and stays fresh, as
   * with `open`. Signals are only read where none are known, as sweeps keep the rest.
   */
  async openMany(repo: string, prKeys: string[]) {
    for (const key of prKeys) this.opened.add(key)
    const current = () => prKeys.flatMap(key => this.snapshots.get(key) ?? [])
    const followed = current()
      .filter(s => !this.wantsDetail(s))
      .map(s => ({ ...s, followed: true }))
    if (followed.length) {
      for (const s of followed) this.snapshots.set(s.pr.key, s)
      await this.options.store.putSnapshots(followed)
    }
    await this.fetchDetailsFor(repo, current().filter(readsAgainOnOpen))
    await this.fetchSignalsFor(current().filter(s => s.pr.status === 'open' && !s.pr.signals))
  }

  /** Reads PRs of one repo again now, in batches, as after the app changed them. */
  async refreshMany(repo: string, prKeys: string[]) {
    await this.fetchDetailsFor(
      repo,
      prKeys.flatMap(key => this.snapshots.get(key) ?? []),
    )
  }

  /** Checks finish without touching `updatedAt`, and only the PR on screen shows them. */
  async refreshSignals(prKey: string) {
    const prior = this.snapshots.get(prKey)
    if (prior?.pr.status !== 'open') return
    const signals = await this.options.host.fetchSignals(prior.pr.nodeId)
    // A sync may have replaced the snapshot while this was out.
    const current = this.snapshots.get(prKey)
    const patched = signals && current && patchSignals(current, signals)
    if (!patched) return
    this.snapshots.set(prKey, patched)
    await this.options.store.putSnapshots([patched])
    this.options.onChange?.([patched])
  }

  /** For when the viewer asks: whatever waits for an interval runs next time it's called. */
  expireSweeps(repo: string) {
    this.lastSweepAt.delete(repo)
    this.lastSignalsSweepAt.delete(repo)
    this.lastInvolvedAt.delete(repo)
  }

  /**
   * Keeps review decisions and checks current for the PRs the viewer has a part in.
   * Separate from `sync`, because reading every check takes seconds, which shouldn't
   * hold up new comments, and a failure here says nothing about the sync.
   */
  sweepSignals(repo: string): Promise<void> {
    const existing = this.sweepingSignals.get(repo)
    if (existing) return existing
    const run = this.runSignalsSweep(repo).finally(() => this.sweepingSignals.delete(repo))
    this.sweepingSignals.set(repo, run)
    return run
  }

  private async runSignalsSweep(repo: string) {
    const now = this.now()
    const last = this.lastSignalsSweepAt.get(repo)
    if (last !== undefined && now - last < SIGNALS_SWEEP_INTERVAL_MS) return
    // Set before reading, so a failure waits its turn rather than retrying on every poll.
    this.lastSignalsSweepAt.set(repo, now)

    await this.fetchSignalsFor(this.signalsSweepCandidates(repo))
  }

  private signalsSweepCandidates(repo: string): PullSnapshot[] {
    return this.forRepo(repo).filter(s => s.pr.status === 'open' && this.wantsDetail(s))
  }

  /** `onBatch` gets how many have been read so far. */
  private async fetchSignalsFor(snapshots: PullSnapshot[], onBatch?: (done: number) => void) {
    const keys = new Map(snapshots.map(s => [s.pr.nodeId, s.pr.key]))
    const ids = [...keys.keys()]

    for (let i = 0; i < ids.length; i += SIGNALS_BATCH_SIZE) {
      const results = await this.options.host.fetchManySignals(ids.slice(i, i + SIGNALS_BATCH_SIZE))
      const changed: PullSnapshot[] = []
      for (const { nodeId, signals } of results) {
        // A sync may have replaced the snapshot while this was out.
        const current = this.snapshots.get(keys.get(nodeId)!)
        const patched = current?.pr.status === 'open' ? patchSignals(current, signals) : null
        if (patched) {
          this.snapshots.set(patched.pr.key, patched)
          changed.push(patched)
        }
      }
      if (changed.length) {
        await this.options.store.putSnapshots(changed)
        this.options.onChange?.(changed)
      }
      onBatch?.(Math.min(i + SIGNALS_BATCH_SIZE, ids.length))
    }
  }

  /**
   * At most one sync per repo; a concurrent call joins the running one. An initial sync
   * reads in smaller batches and waits for checks too, so its progress can be shown.
   */
  sync(repo: string, options: { initial?: boolean } = {}): Promise<SyncResult> {
    const existing = this.running.get(repo)
    if (existing) return existing
    const run = this.runSync(repo, options.initial ?? false).finally(() => this.running.delete(repo))
    this.running.set(repo, run)
    return run
  }

  private forRepo(repo: string): PullSnapshot[] {
    return this.all().filter(s => s.pr.repo === repo)
  }

  private async runSync(repo: string, initial: boolean): Promise<SyncResult> {
    const result = await this.syncPulls(repo, initial ? INITIAL_BATCH_SIZE : BATCH_SIZE)
    if (initial) await this.readInitialChecks(repo)
    return result
  }

  /** Reads checks for the PRs the viewer has a part in, as the signals sweep would. */
  private async readInitialChecks(repo: string) {
    const { onProgress } = this.options
    const candidates = this.signalsSweepCandidates(repo)
    const total = candidates.length
    // Counts as this interval's sweep, so the regular one doesn't read it all again.
    this.lastSignalsSweepAt.set(repo, this.now())

    onProgress?.({ repo, stage: 'checks', done: 0, total })
    try {
      await this.fetchSignalsFor(candidates, done => onProgress?.({ repo, stage: 'checks', done, total }))
    } catch {
      // Checks say nothing about the sync, and the regular sweep reads them again later.
    }
    onProgress?.({ repo, stage: 'done', done: 0, total: 0 })
  }

  private async syncPulls(repo: string, batchSize: number): Promise<SyncResult> {
    const { host, store, onProgress } = this.options
    const meta = await store.getSyncMeta(repo)
    const now = this.now()
    const fullWalk = meta.etag === null || now - meta.lastFullAt >= FULL_WALK_INTERVAL_MS

    // A full walk has to read every page, so it can't stop on the probe.
    const first = await host.listOpenPulls(repo, 1, fullWalk ? null : meta.etag)
    if (first.kind === 'not_modified') {
      await this.refreshInvolved(repo, false)
      // Still finish anything an earlier run left behind.
      await this.fetchPendingDetails(repo, batchSize)
      await this.readOutcomes(repo)
      await this.sweepThreadStates(repo)
      return { repo, notModified: true, pushed: [] }
    }

    const cached = this.forRepo(repo).map(s => s.pr)
    const cachedByKey = new Map(cached.map(p => [p.key, p]))
    const listed = [...first.pulls]
    let hasNext = first.hasNext
    onProgress?.({ repo, stage: 'listing', done: listed.length, total: null })

    // Sorted by update time, so a page ending on a known PR ends the news.
    for (let page = 2; hasNext; page++) {
      const oldest = listed.at(-1)
      if (!fullWalk && oldest && cachedByKey.get(oldest.key)?.updatedAt === oldest.updatedAt) break
      const next = await host.listOpenPulls(repo, page, null)
      if (next.kind !== 'page') break
      listed.push(...next.pulls)
      hasNext = next.hasNext
      onProgress?.({ repo, stage: 'listing', done: listed.length, total: null })
    }

    const diff = diffIndex({ cached, listed, complete: !hasNext })

    const changed: PullSnapshot[] = []
    for (const pr of [...diff.added, ...diff.updated]) changed.push(this.mergeIndexEntry(pr))
    for (const key of diff.gone) {
      const prior = this.snapshots.get(key)
      if (!prior) continue
      const closed: PullSnapshot = { ...prior, pr: { ...prior.pr, status: 'closed' } }
      this.snapshots.set(key, closed)
      changed.push(closed)
      this.closingNow.add(key)
    }

    if (changed.length) {
      await store.putSnapshots(changed)
      this.options.onChange?.(changed)
    }

    await store.setSyncMeta(repo, {
      etag: first.etag,
      lastFullAt: !hasNext ? now : meta.lastFullAt,
    })

    // Activity on a PR the viewer isn't part of may be someone mentioning them.
    const news = [...diff.added, ...diff.updated].some(p => !this.wantsDetail(this.snapshots.get(p.key)!))
    await this.refreshInvolved(repo, news)
    await this.fetchPendingDetails(repo, batchSize)
    await this.readOutcomes(repo)
    await this.sweepThreadStates(repo)

    return { repo, notModified: false, pushed: diff.pushed.map(p => p.key) }
  }

  /**
   * The index can't say whether a PR was merged or who closed it, so every closed PR whose
   * conversation was read is read once more. Its involvement may be gone by now, as search
   * lists open PRs only. This also catches PRs that closed before this was read.
   */
  private async readOutcomes(repo: string) {
    const unknown = this.forRepo(repo).filter(
      s => s.detailUpdatedAt !== null && outcomeUnknown(s.pr) && !this.outcomesAsked.has(s.pr.key),
    )
    await this.fetchDetailsFor(repo, unknown)
    for (const s of unknown) {
      this.outcomesAsked.add(s.pr.key)
      this.closingNow.delete(s.pr.key)
    }
  }

  /** Catches resolves and unresolves, which leave `updatedAt` alone. */
  private async sweepThreadStates(repo: string) {
    const now = this.now()
    const last = this.lastSweepAt.get(repo)
    if (last !== undefined && now - last < THREAD_SWEEP_INTERVAL_MS) return

    const candidates = this.forRepo(repo).filter(s => s.pr.status === 'open' && s.threads.some(t => t.kind === 'code'))
    const byNodeId = new Map(candidates.map(s => [s.pr.nodeId, s]))
    const ids = [...byNodeId.keys()]

    const changed: PullSnapshot[] = []
    for (let i = 0; i < ids.length; i += SWEEP_BATCH_SIZE) {
      const states = await this.options.host.fetchThreadStates(repo, ids.slice(i, i + SWEEP_BATCH_SIZE))
      for (const state of states) {
        const snapshot = byNodeId.get(state.nodeId)
        const patched = snapshot && patchThreadStates(snapshot, state.threads)
        if (patched) {
          this.snapshots.set(patched.pr.key, patched)
          changed.push(patched)
        }
      }
    }
    this.lastSweepAt.set(repo, now)

    if (changed.length) {
      await this.options.store.putSnapshots(changed)
      this.options.onChange?.(changed)
    }
  }

  /** Index fields replace the old ones; threads stay until the detail fetch. */
  private mergeIndexEntry(pr: PullRequest): PullSnapshot {
    const prior = this.snapshots.get(pr.key)
    const merged: PullSnapshot = prior
      ? { ...prior, pr: { ...pr, stats: prior.pr.stats, signals: carriedSignals(prior.pr, pr) } }
      : { pr, threads: [], events: [], detailUpdatedAt: null, pushActivity: [], pushActivityHead: null }
    this.snapshots.set(pr.key, merged)
    return merged
  }

  /**
   * Only PRs the viewer has a part in get their threads fetched. The rest are
   * listed from the index, and load when opened. Roles count too, because the
   * index alone shows a new review request or assignment before search does.
   */
  private wantsDetail(s: PullSnapshot): boolean {
    return (
      Boolean(s.followed) ||
      Boolean(this.involved.get(s.pr.repo)?.has(s.pr.number)) ||
      deriveRole(s, this.options.viewer) !== 'other'
    )
  }

  private async refreshInvolved(repo: string, force: boolean) {
    const now = this.now()
    const last = this.lastInvolvedAt.get(repo)
    if (!force && last !== undefined && now - last < INVOLVED_CHECK_INTERVAL_MS) return
    try {
      this.involved.set(repo, await this.options.host.listInvolvedPulls(repo, this.options.viewer.login))
      this.lastInvolvedAt.set(repo, now)
    } catch (e) {
      // The last answer stays good enough, and this asks again on the next poll.
      if (e instanceof HostError && (e.kind === 'rate_limited' || e.kind === 'auth')) throw e
    }
  }

  /** Fetches what's stale, the viewer's own PRs first, so they show up soonest. */
  private async fetchPendingDetails(repo: string, batchSize: number) {
    const { viewer, onProgress } = this.options
    const rank = (s: PullSnapshot) => ROLE_ORDER.indexOf(deriveRole(s, viewer))
    const queue = this.forRepo(repo)
      .filter(s => needsDetail(s) && this.wantsDetail(s))
      .sort((a, b) => rank(a) - rank(b) || b.pr.updatedAt.localeCompare(a.pr.updatedAt))
    const total = queue.length

    onProgress?.({ repo, stage: 'threads', done: 0, total })
    await this.fetchDetailsFor(repo, queue, {
      batchSize,
      onBatch: done => onProgress?.({ repo, stage: 'threads', done, total }),
    })
  }

  /**
   * Fetches in batches, in the given order, saving each batch as it arrives.
   * `onBatch` gets how many have been fetched so far.
   */
  private async fetchDetailsFor(
    repo: string,
    snapshots: PullSnapshot[],
    { batchSize = BATCH_SIZE, onBatch }: { batchSize?: number; onBatch?: (done: number) => void } = {},
  ) {
    const { store, onChange } = this.options
    const queue = [...snapshots]
    while (queue.length) {
      const batch = queue.splice(0, batchSize)
      const fetched = await this.fetchBatch(
        repo,
        batch.map(s => s.pr.nodeId),
      )

      const merged = await this.withPushes(repo, fetched)
      if (merged.length) {
        for (const s of merged) this.snapshots.set(s.pr.key, s)
        await store.putSnapshots(merged)
        onChange?.(merged)
      }

      // A PR the host didn't return would otherwise be retried on every poll.
      const returned = new Set(merged.map(s => s.pr.nodeId))
      const missing = batch.filter(s => !returned.has(s.pr.nodeId))
      if (missing.length) await this.markUnavailable(missing)
      onBatch?.(snapshots.length - queue.length)
    }
  }

  private async markUnavailable(missing: PullSnapshot[]) {
    const closed = missing.map((s): PullSnapshot => ({ ...s, pr: { ...s.pr, status: 'closed' } }))
    for (const s of closed) this.snapshots.set(s.pr.key, s)
    await this.options.store.putSnapshots(closed)
    this.options.onChange?.(closed)
  }

  /** Large batches can time out on the host's side, so failures split in half. */
  private async fetchBatch(repo: string, nodeIds: string[]): Promise<PullSnapshot[]> {
    try {
      return await this.options.host.fetchPulls(repo, nodeIds)
    } catch (e) {
      if (e instanceof HostError && e.kind === 'server' && nodeIds.length > 1) {
        const middle = Math.ceil(nodeIds.length / 2)
        const left = await this.fetchBatch(repo, nodeIds.slice(0, middle))
        const right = await this.fetchBatch(repo, nodeIds.slice(middle))
        return [...left, ...right]
      }
      throw e
    }
  }

  /** Adds push events, fetching exact times only where they can matter, a few PRs at a time. */
  private withPushes(repo: string, fetched: PullSnapshot[]): Promise<PullSnapshot[]> {
    return mapAtMost(PUSH_ACTIVITY_AT_ONCE, fetched, incoming => this.withPushesOf(repo, incoming))
  }

  private async withPushesOf(repo: string, incoming: PullSnapshot): Promise<PullSnapshot> {
    const { key } = incoming.pr
    const prior = this.snapshots.get(key)
    let activity = prior?.pushActivityHead === incoming.pr.headOid ? prior.pushActivity : null
    let activityHead = activity ? incoming.pr.headOid : null

    if (!activity && wantsPushActivity(incoming, this.opened.has(key), this.closingNow.has(key))) {
      try {
        activity = await this.options.host.fetchPushActivity(repo, incoming.pr.headRef)
        activityHead = incoming.pr.headOid
      } catch (e) {
        // Without exact times, pushes fall back to commit dates.
        if (e instanceof HostError && (e.kind === 'rate_limited' || e.kind === 'auth')) throw e
      }
    }

    return {
      ...incoming,
      // Never missing once read, or `open` would read it again every time.
      baseChanges: incoming.baseChanges ?? [],
      pr: { ...incoming.pr, signals: prior ? carriedSignals(prior.pr, incoming.pr) : null },
      followed: prior?.followed,
      events: buildPushEvents(incoming, activity ?? []),
      pushActivity: activity ?? [],
      pushActivityHead: activityHead,
    }
  }
}

/** Maps every item, in order, with at most `limit` calls running at once. A failure stops new calls. */
async function mapAtMost<T, R>(limit: number, items: T[], map: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = []
  let next = 0
  let failed = false
  const worker = async () => {
    while (!failed && next < items.length) {
      const index = next++
      try {
        results[index] = await map(items[index]!)
      } catch (e) {
        failed = true
        throw e
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}
