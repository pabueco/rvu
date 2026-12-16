import { DatabaseSync } from 'node:sqlite'
import { beforeAll, describe, expect, it } from 'vitest'
import { GitHubAdapter } from '../../adapters/github/adapter'
import { createNodeTransport } from '../../adapters/github/nodeTransport'
import type { Db, Row, SqlValue } from '../../adapters/store/db'
import { migrate } from '../../adapters/store/migrations'
import { SqliteStore } from '../../adapters/store/sqliteStore'
import { replyTarget } from '../../core/compose/reply'
import { prState, prStateChanges, type ChangeablePrState } from '../../core/domain/prStatus'
import { deriveThreadViews, emptyLocalState, type ThreadView } from '../../core/domain/threadView'
import { SyncEngine } from '../../core/sync/engine'
import { assertSandbox, SANDBOX } from './guard'

function memoryDb(): Db {
  const raw = new DatabaseSync(':memory:')
  return {
    select: async (sql: string, params: SqlValue[] = []) => raw.prepare(sql).all(...params) as unknown as Row[],
    batch: async statements => {
      raw.exec('BEGIN')
      try {
        for (const s of statements) raw.prepare(s.sql).run(...(s.params ?? []))
        raw.exec('COMMIT')
      } catch (e) {
        raw.exec('ROLLBACK')
        throw e
      }
    },
  }
}

/**
 * The whole path with real sync, storage and mutations. One account can't be
 * "someone else", so the same data is derived for two viewers: the account that
 * wrote everything, and a colleague who sees those messages as someone else's.
 */
describe('reply and resolve, end to end', () => {
  let adapter: GitHubAdapter
  let engine: SyncEngine
  let login: string

  const threadsFor = (viewerLogin: string): ThreadView[] =>
    deriveThreadViews({
      snapshots: engine.all(),
      viewer: { login: viewerLogin, teams: [] },
      local: emptyLocalState(),
    })
  const plain = (views: ThreadView[], kind: string) =>
    views.find(v => v.pr.headRef === 'seed/plain' && v.thread.kind === kind)!

  beforeAll(async () => {
    assertSandbox(SANDBOX)
    adapter = new GitHubAdapter(await createNodeTransport())
    const db = memoryDb()
    await migrate(db)
    const me = await adapter.viewer()
    login = me.login
    engine = new SyncEngine({ host: adapter, store: new SqliteStore(db), viewer: me })
    await engine.sync(SANDBOX)
  })

  it('a reply in a code thread moves it to Waiting, and to Needs you for a colleague', async () => {
    const before = plain(threadsFor(login), 'code')
    const target = replyTarget(before.thread, before.pr.nodeId, `e2e reply ${Date.now()}`)
    if (target?.kind !== 'thread') throw new Error('expected a thread reply')
    await adapter.replyToThread(target.threadId, target.body)
    await engine.refresh(before.pr.key)

    const mine = plain(threadsFor(login), 'code')
    expect(mine.messages.length).toBe(before.messages.length + 1)
    expect(mine.lastMessage?.body).toBe(target.body)
    expect(mine.state).toBe('waiting')

    // A colleague who hasn't spoken and isn't mentioned has no stake in this.
    expect(plain(threadsFor('someone-else'), 'code').state).toBe('quiet')
  })

  it('mentioning a colleague puts it in their inbox, marked unread', async () => {
    const view = plain(threadsFor(login), 'code')
    await adapter.replyToThread(view.thread.remoteId!, `@some-colleague please look ${Date.now()}`)
    await engine.refresh(view.pr.key)

    const theirs = plain(threadsFor('some-colleague'), 'code')
    expect(theirs.state).toBe('needs_you')
    expect(theirs.unread).toBe(true)
    expect(theirs.reason).toContain(`@${login}`)
    expect(plain(threadsFor(login), 'code').state).toBe('waiting')
  })

  it('a reply added to a review stays pending in its thread, and goes with the review', async () => {
    const view = plain(threadsFor(login), 'code')
    const reviewId = await adapter.startPendingReview(view.pr.nodeId)
    try {
      const body = `e2e pending ${Date.now()}`
      await adapter.replyToThread(view.thread.remoteId!, body, reviewId)
      const pending = await engine.refresh(view.pr.key)
      expect(pending?.pendingReview).toEqual({ id: reviewId })
      expect(pending?.events.find(e => e.body === body)).toMatchObject({ threadKey: view.thread.key, pending: true })

      const after = plain(threadsFor(login), 'code')
      expect(after.messages.length).toBe(view.messages.length)
      expect(after.state).toBe(view.state)
      expect(after.inReview).toBe(true)
    } finally {
      await adapter.deletePendingReview(reviewId)
    }
    const discarded = await engine.refresh(view.pr.key)
    expect(discarded?.pendingReview ?? null).toBeNull()
    expect(discarded?.events.some(e => e.pending)).toBe(false)
  })

  it('a new comment in a review is a pending thread, which can be edited and deleted', async () => {
    const { pr } = plain(threadsFor(login), 'code')
    const body = `e2e pending thread ${Date.now()}`
    const ours = () => threadsFor(login).find(v => v.messages.some(m => m.body?.startsWith(body)))

    const reviewId = await adapter.startPendingReview(pr.nodeId)
    try {
      const place = { subject: 'lines', side: 'new', startSide: 'new', start: 1, end: 1 } as const
      await adapter.addReviewThread(reviewId, { path: 'plain.txt', place, commit: pr.headOid }, body)
      await engine.refresh(pr.key)
      expect(ours()).toMatchObject({
        state: 'pending',
        thread: { path: 'plain.txt', place, can: { reply: false, resolve: false } },
        messages: [{ pending: true, remote: { can: { edit: true, delete: true } } }],
      })

      const remote = ours()!.messages[0]!.remote!
      await adapter.editMessage(remote, `${body} edited`)
      await engine.refresh(pr.key)
      expect(ours()).toMatchObject({ state: 'pending', messages: [{ body: `${body} edited` }] })

      await adapter.deleteMessage(remote)
      const deleted = await engine.refresh(pr.key)
      expect(ours()).toBeUndefined()
      expect(deleted?.events.some(e => e.pending)).toBe(false)
    } finally {
      const left = await engine.refresh(pr.key)
      if (left?.pendingReview) await adapter.deletePendingReview(left.pendingReview.id)
    }
  })

  it('a main-thread comment shows up as the viewer waiting', async () => {
    const view = plain(threadsFor(login), 'main')
    const body = `e2e main ${Date.now()}`
    await adapter.addComment(view.pr.nodeId, body)
    await engine.refresh(view.pr.key)
    const after = plain(threadsFor(login), 'main')
    expect(after.lastMessage?.body).toBe(body)
    expect(after.state).toBe('waiting')
  })

  it('resolving and unresolving change the state, and survive a refetch', async () => {
    const view = plain(threadsFor(login), 'code')

    expect(await adapter.setThreadResolved(view.thread.remoteId!, true)).toBe(true)
    await engine.refresh(view.pr.key)
    expect(plain(threadsFor(login), 'code').state).toBe('resolved')

    expect(await adapter.setThreadResolved(view.thread.remoteId!, false)).toBe(false)
    await engine.refresh(view.pr.key)
    expect(plain(threadsFor(login), 'code').state).toBe('waiting')
  })

  const messageNamed = (kind: 'code' | 'main', body: string) =>
    plain(threadsFor(login), kind).messages.find(m => m.body === body)

  /** Reacts, edits and deletes a comment made for this, so the sandbox ends up as it was. */
  async function exerciseComment(
    kind: 'code' | 'main',
    post: (view: ThreadView, body: string) => Promise<void>,
    remoteKind: string,
  ) {
    const view = plain(threadsFor(login), kind)
    const body = `e2e actions ${Date.now()}`
    await post(view, body)
    await engine.refresh(view.pr.key)
    const posted = messageNamed(kind, body)!
    expect(posted.remote).toMatchObject({ kind: remoteKind, can: { edit: true, delete: true, react: true } })
    expect(posted.reactions).toEqual([])
    expect(posted.editedAt).toBeUndefined()

    try {
      const added = await adapter.setReaction(posted.remote!.id, 'ROCKET', true)
      expect(added).toEqual([{ content: 'ROCKET', count: 1, viewerReacted: true }])
      await engine.refresh(view.pr.key)
      expect(messageNamed(kind, body)!.reactions).toEqual(added)
      expect(await adapter.setReaction(posted.remote!.id, 'ROCKET', false)).toEqual([])

      const edited = `${body} edited`
      await adapter.editMessage(posted.remote!, edited)
      await engine.refresh(view.pr.key)
      const after = messageNamed(kind, edited)!
      expect(after.id).toBe(posted.id)
      expect(after.bodyHtml).toContain('edited')
      expect(after.editedAt).toBeTruthy()
    } finally {
      await adapter.deleteMessage(posted.remote!)
    }
    await engine.refresh(view.pr.key)
    expect(plain(threadsFor(login), kind).messages.some(m => m.id === posted.id)).toBe(false)
  }

  it('reacts to, edits and deletes a main-thread comment', () =>
    exerciseComment('main', (view, body) => adapter.addComment(view.pr.nodeId, body), 'issue_comment'))

  it('reacts to, edits and deletes a comment in a code thread', () =>
    exerciseComment('code', (view, body) => adapter.replyToThread(view.thread.remoteId!, body), 'review_comment'))

  it('reacts to and edits a PR’s description, which it acts on through the PR', async () => {
    const view = plain(threadsFor(login), 'main')
    const description = view.messages.find(m => m.kind === 'description')!
    expect(description.remote).toMatchObject({ kind: 'pull', id: view.pr.nodeId, can: { delete: false } })

    const reactions = await adapter.setReaction(description.remote!.id, 'EYES', true)
    expect(reactions).toContainEqual({ content: 'EYES', count: 1, viewerReacted: true })
    await adapter.setReaction(description.remote!.id, 'EYES', false)

    // Saving the same text still goes through the mutation, and leaves the sandbox as it was.
    await adapter.editMessage(description.remote!, description.body!)
    await engine.refresh(view.pr.key)
    expect(plain(threadsFor(login), 'main').messages.find(m => m.kind === 'description')!.body).toBe(description.body)
  })

  it('refuses to delete what the host can’t delete', async () => {
    const description = plain(threadsFor(login), 'main').messages.find(m => m.kind === 'description')!
    await expect(adapter.deleteMessage(description.remote!)).rejects.toThrow('can’t be deleted')
  })

  it('moves a PR between draft, open and closed, and ends up open', async () => {
    const { key, nodeId } = plain(threadsFor(login), 'main').pr
    const current = () => engine.all().find(s => s.pr.key === key)!.pr
    const moveTo = async (target: ChangeablePrState) => {
      for (const change of prStateChanges(current(), target)) await adapter.changePrState(nodeId, change)
      await engine.refresh(key)
    }

    try {
      // Each step of `prStateChanges`, including both ways out of closed.
      for (const target of ['draft', 'closed', 'open', 'closed', 'draft', 'open'] as const) {
        await moveTo(target)
        expect(prState(current())).toBe(target)
      }
    } finally {
      await engine.refresh(key)
      await moveTo('open')
    }
  })
})
