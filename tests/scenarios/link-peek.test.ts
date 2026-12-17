import { SqliteStore } from '@adapters/store/sqliteStore'
import type { LinkTarget } from '@core/domain/linkTargets'
import type { Commit, PrSignals } from '@core/domain/types'
import { HostError } from '@core/sync/interfaces'
import { anna, codeThread, comment, me, pr, snapshot } from '@core/testing/builders'
import { mount } from '@vue/test-utils'
import { describe, expect, it, onTestFinished } from 'vitest'
import { defineComponent, effectScope, h, nextTick, shallowRef } from 'vue'
import type CardComponent from '~/components/peek/Card.vue'
import type PopoverComponent from '~/components/peek/Popover.vue'
import type { Peek } from '~/components/peek/usePeek'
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
const thread = codeThread(own, 'T1', { isResolved: true })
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

/** Gives `o/r` a checkout that has the linked file. */
async function addCheckout(world: World) {
  world.git.setHistory(CHECKOUT, {
    repo: 'o/r',
    parents: { [SHA]: [] },
    diffs: {},
    files: { [`${SHA}:src/a.ts`]: 'the file' },
  })
  await new SqliteStore(world.db).setSetting('checkouts', { 'o/r': CHECKOUT })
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
    const { hover } = await bootWithPrs(addCheckout)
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

/** The card for a peek, with what its footer says and its link. */
async function cardOf(peek: Peek) {
  const card = (await import('~/components/peek/Card.vue')) as { default: typeof CardComponent }
  const wrapper = mount(card.default, { props: { peek }, global: { stubs: { CodeDiff: true } } })
  const footer = wrapper.find('footer')
  const link = footer.exists() ? footer.find('button') : null

  return {
    wrapper,
    footer: footer.exists() ? footer.text() : null,
    link: link?.exists() ? link.text() : null,
    open: () => footer.get('button').trigger('click'),
  }
}

describe('the card of a hovered link', () => {
  it('a pr rvu has can be opened there', async () => {
    const { app, hover } = await bootWithPrs()
    const card = await cardOf(await hover(OWN))
    expect(card.link).toBe('Open in rvu')

    await card.open()
    await app.settle()
    const { selection } = await import('~/composables/workspace/state')
    expect(selection.value).toEqual({ kind: 'pr', prKey: 'o/r#1' })
    expect(card.wrapper.emitted('opened')).toHaveLength(1)
  })

  it("a pr rvu doesn't have has no link", async () => {
    const { hover } = await bootWithPrs()
    const card = await cardOf(await hover(ELSEWHERE))

    expect(card.link).toBeNull()
    expect(card.footer).toBe('Approved')
  })

  it("a pr rvu knows but hasn't read shows its status", async () => {
    const { world, hover } = await bootWithPrs()
    world.github.seed(snapshot(pr(2, { title: 'Not read', signals })))

    const card = await cardOf(await hover(UNREAD))
    expect(card.footer).toContain('Approved')
  })

  it("a merged pr rvu doesn't have has no footer", async () => {
    const { world, hover } = await bootWithPrs()
    world.github.seed(snapshot({ ...elsewhere, status: 'closed', merged: true }))

    const card = await cardOf(await hover(ELSEWHERE))
    expect(card.wrapper.text()).toContain('Merged')
    expect(card.footer).toBeNull()
  })

  it('a comment opens in its thread', async () => {
    const { app, hover } = await bootWithPrs()
    const card = await cardOf(await hover({ kind: 'comment', repo: 'o/r', number: 1, anchor: 'discussion_r1' }))
    await card.open()
    await app.settle()

    const { openedAt, selectedThreadKey, selection } = await import('~/composables/workspace/state')
    expect(selection.value).toEqual({ kind: 'pr', prKey: 'o/r#1' })
    expect(selectedThreadKey.value).toBe(thread.key)
    expect(openedAt.value.messageId).toBe(asked.id)
  })

  it('a comment says what came of its thread', async () => {
    const { hover } = await bootWithPrs(world => {
      const reply = comment(thread.key, own.key, me, '2025-12-31T11:00:00Z')
      world.github.seed(snapshot(own, { threads: [thread], events: [asked, reply] }))
    })
    const card = await cardOf(await hover({ kind: 'comment', repo: 'o/r', number: 1, anchor: 'discussion_r1' }))

    expect(card.footer).toContain('1 reply')
    expect(card.footer).toContain('Resolved')
  })

  it('code opens in the editor at its first line', async () => {
    const { world, app, hover } = await bootWithPrs(addCheckout)
    const card = await cardOf(await hover(CODE))
    expect(card.link).toBe('Open in VS Code')

    await card.open()
    await app.settle()
    expect(world.editorLaunches).toEqual([
      { kind: 'program', program: 'code', args: [CHECKOUT, '-g', `${CHECKOUT}/src/a.ts:10`] },
    ])
    expect(world.editorEnvs).toEqual([{ RVU_FOLDER: CHECKOUT, RVU_FILE: `${CHECKOUT}/src/a.ts`, RVU_LINE: '10' }])
  })

  it('code without a checkout says so', async () => {
    const { hover } = await bootWithPrs()
    const card = await cardOf(await hover(CODE))

    expect(card.wrapper.text()).toContain('No local checkout set for o/r')
    expect(card.footer).toBeNull()
  })
})

/** The app's popover, with a link to the viewer's PR in markdown beside it. */
async function mountPopover() {
  const popover = (await import('~/components/peek/Popover.vue')) as { default: typeof PopoverComponent }
  const UPopover = defineComponent({
    props: { open: { type: Boolean, required: true } },
    setup:
      (props, { slots }) =>
      () =>
        props.open ? h('div', { 'data-test': 'popover' }, slots.content?.()) : null,
  })
  const Host = defineComponent(() => () => [
    h('div', { class: 'markdown-body' }, [h('a', { href: 'https://github.com/o/r/pull/1' }, 'a link')]),
    h(popover.default),
  ])
  const page = mount(Host, { attachTo: document.body, global: { stubs: { UPopover } } })
  onTestFinished(() => page.unmount())

  return { link: page.get('.markdown-body a'), card: () => page.find('[data-test=popover]') }
}

describe('the popover', () => {
  it('shows the link’s card until a key moves the viewer on', async () => {
    const { app } = await bootWithPrs()
    const { link, card } = await mountPopover()

    await link.trigger('pointerover')
    await app.passTime(300)
    expect(card().text()).toContain('Mine')

    await link.trigger('keydown', { key: 'j' })
    expect(card().exists()).toBe(false)
  })
})
