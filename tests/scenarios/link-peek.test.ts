import { SqliteStore } from '@adapters/store/sqliteStore'
import type { LinkTarget } from '@core/domain/linkTargets'
import type { Commit, PrSignals } from '@core/domain/types'
import { HostError } from '@core/sync/interfaces'
import { anna, codeThread, comment, me, pr, snapshot } from '@core/testing/builders'
import { describe, expect, it } from 'vitest'
import { effectScope, nextTick, shallowRef } from 'vue'
import { boot, type App } from './harness/driver'
import { addRepoToDb, createWorld, type World } from './harness/world'

const CHECKOUT = '/src/r'
const SHA = '0123456789abcdef0123456789abcdef01234567'

const OWN: LinkTarget = { kind: 'pr', repo: 'o/r', number: 1 }
const UNREAD: LinkTarget = { kind: 'pr', repo: 'o/r', number: 2 }
const ELSEWHERE: LinkTarget = { kind: 'pr', repo: 'x/y', number: 5 }
const CODE: LinkTarget = { kind: 'code', repo: 'o/r', sha: SHA, path: 'src/a.ts', lines: { start: 10, end: 12 } }

const signals: PrSignals = { reviewDecision: 'approved', mergeable: 'conflicting', checks: null }

const own = pr(1, { title: 'Mine', author: me })
const thread = codeThread(own, 'T1')
const asked = { ...comment(thread.key, own.key, anna, '2025-12-31T10:00:00Z'), url: `${own.url}#discussion_r1` }

const elsewhere = pr(5, { key: 'x/y#5', nodeId: 'xy5', repo: 'x/y', title: 'Elsewhere', signals })

const commit: Commit = {
  sha: SHA,
  headline: 'Cap exports',
  body: '',
  at: '2025-12-31T10:00:00Z',
  author: null,
  authorName: 'Ann',
  stats: null,
}

/**
 * `o/r` is added. Its PR 1 is the viewer's own, read with a comment on it. PR 2 doesn't involve them, so
 * the sync lists it and never reads it. `x/y` is only on GitHub.
 */
async function bootWithPrs(prepare: (world: World) => Promise<void> | void = () => {}) {
  const world = createWorld()
  world.github.seed(snapshot(own, { threads: [thread], events: [asked] }), snapshot(pr(2, { title: 'Not read' })))
  await addRepoToDb(world, 'o/r')
  await prepare(world)
  const app = await boot(world)
  await app.settle()

  world.github.seed(snapshot(elsewhere))
  world.github.seedCommit('x/y', commit)
  return { world, app, ...(await peeking(app)) }
}

/** Hovers links by their targets, as the popover does. Null is leaving. */
async function peeking(app: App) {
  const { usePeek } = await import('~/components/peek/usePeek')
  const target = shallowRef<LinkTarget | null>(null)
  const peek = effectScope(true).run(() => usePeek(() => target.value))!

  async function hover(next: LinkTarget | null) {
    target.value = next && { ...next }
    await nextTick()
    await app.settle()
    return peek.value
  }

  return { target, peek, hover }
}

describe('what a hovered link shows', () => {
  it('shows a pr rvu has without a request', async () => {
    const { world, hover } = await bootWithPrs()

    expect(await hover(OWN)).toMatchObject({ kind: 'pr', snapshot: { pr: { title: 'Mine' } } })
    expect(world.github.calls('fetchPull')).toBe(0)
  })

  it('loads any other pr whole, with its signals', async () => {
    const { world, hover } = await bootWithPrs()

    expect(await hover(ELSEWHERE)).toMatchObject({ kind: 'pr', snapshot: { pr: { title: 'Elsewhere', signals } } })

    const { snapshots } = await import('~/composables/workspace/state')
    expect(snapshots.value.has('x/y#5')).toBe(false)
    const stored = await new SqliteStore(world.db).loadSnapshots()
    expect(stored.map(s => s.pr.key)).not.toContain('x/y#5')
  })

  it("a pr rvu knows but hasn't read is loaded", async () => {
    const { world, hover } = await bootWithPrs()
    const { snapshots } = await import('~/composables/workspace/state')
    expect(snapshots.value.get('o/r#2')!.detailUpdatedAt).toBeNull()

    const read = { pr: { number: 2 }, detailUpdatedAt: pr(2).updatedAt }
    expect(await hover(UNREAD)).toMatchObject({ kind: 'pr', snapshot: read })
    expect(world.github.calls('fetchPull')).toBe(1)
  })

  it('asks once within 5 minutes', async () => {
    const { world, app, hover } = await bootWithPrs()
    await hover(ELSEWHERE)
    await hover(null)
    await hover(ELSEWHERE)
    expect(world.github.calls('fetchPull')).toBe(1)

    await app.passTime(5 * 60_000)
    await hover(null)
    await hover(ELSEWHERE)
    expect(world.github.calls('fetchPull')).toBe(2)
  })

  it('keeps what it showed while the popover closes', async () => {
    const { hover } = await bootWithPrs()
    await hover(OWN)
    expect(await hover(null)).toMatchObject({ kind: 'pr' })
  })

  it('finds a comment by its link', async () => {
    const { world, hover } = await bootWithPrs()

    const peek = await hover({ kind: 'comment', repo: 'o/r', number: 1, anchor: 'discussion_r1' })
    expect(peek).toMatchObject({ kind: 'comment', comment: { id: asked.id } })
    expect(world.github.calls('fetchPull')).toBe(0)
  })

  it('a comment newer than the last sync is loaded', async () => {
    const { world, hover } = await bootWithPrs()
    const newer = { ...comment(thread.key, own.key, anna, '2026-01-01T00:00:00Z'), url: `${own.url}#discussion_r2` }
    world.github.updatePullRequest(own.key, {}, [newer])

    const peek = await hover({ kind: 'comment', repo: 'o/r', number: 1, anchor: 'discussion_r2' })
    expect(peek).toMatchObject({ kind: 'comment', comment: { id: newer.id } })
    expect(world.github.calls('fetchPull')).toBe(1)
  })

  it("says when a pr can't be loaded, and tries again", async () => {
    const { world, hover } = await bootWithPrs()
    world.github.failNext('fetchPull', new HostError('network', 'Couldn’t reach GitHub.'))

    expect(await hover(ELSEWHERE)).toEqual({
      kind: 'failed',
      message: 'Couldn’t load this PR. It may be private or deleted.',
    })
    expect(await hover(ELSEWHERE)).toMatchObject({ kind: 'pr' })
  })

  it.each<[LinkTarget, string]>([
    [{ kind: 'pr', repo: 'x/y', number: 404 }, 'Couldn’t load this PR. It may be private or deleted.'],
    [
      { kind: 'comment', repo: 'x/y', number: 5, anchor: 'discussion_r404' },
      'Couldn’t load this comment. It may be private or deleted.',
    ],
    [{ kind: 'commit', repo: 'x/y', sha: 'fffffff' }, 'Couldn’t load this commit. It may be private or deleted.'],
  ])('says so for what isn’t there (%o)', async (target, message) => {
    const { hover } = await bootWithPrs()
    expect(await hover(target)).toEqual({ kind: 'failed', message })
  })

  it("a late answer doesn't replace the current one", async () => {
    const { world, app, peek, hover } = await bootWithPrs()
    const release = world.github.holdNext('fetchPull')
    expect(await hover(ELSEWHERE)).toEqual({ kind: 'loading' })

    const shown = { kind: 'commit', repo: 'x/y', commit }
    expect(await hover({ kind: 'commit', repo: 'x/y', sha: SHA.slice(0, 7) })).toEqual(shown)
    release()
    await app.settle()
    expect(peek.value).toEqual(shown)
  })

  it('reads code from the checkout', async () => {
    const { hover } = await bootWithPrs(async world => {
      world.git.setHistory(CHECKOUT, {
        repo: 'o/r',
        parents: { [SHA]: [] },
        diffs: {},
        files: { [`${SHA}:src/a.ts`]: 'the file' },
      })
      await new SqliteStore(world.db).setSetting('checkouts', { 'o/r': CHECKOUT })
    })
    expect(await hover(CODE)).toEqual({ kind: 'code', target: CODE, text: 'the file' })
  })

  it('code without a checkout has no text', async () => {
    const { hover } = await bootWithPrs()
    expect(await hover(CODE)).toEqual({ kind: 'code', target: CODE, text: null })
  })

  it("says when code can't be read", async () => {
    const { world, hover } = await bootWithPrs(world =>
      new SqliteStore(world.db).setSetting('checkouts', { 'o/r': CHECKOUT }),
    )
    world.git.setHistory(CHECKOUT, { repo: 'o/r', parents: {}, diffs: {} })
    expect(await hover(CODE)).toEqual({
      kind: 'failed',
      message: 'Couldn’t read this code from the local checkout.',
    })
  })
})
