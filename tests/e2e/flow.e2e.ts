import { DatabaseSync } from 'node:sqlite'
import { beforeAll, describe, expect, it } from 'vitest'
import { GitHubAdapter } from '../../adapters/github/adapter'
import { createNodeTransport } from '../../adapters/github/nodeTransport'
import type { Db, Row, SqlValue } from '../../adapters/store/db'
import { migrate } from '../../adapters/store/migrations'
import { SqliteStore } from '../../adapters/store/sqliteStore'
import { replyTarget } from '../../core/actions/reply'
import { deriveThreadViews, emptyLocalState, type ThreadView } from '../../core/domain/threadView'
import { SyncEngine } from '../../core/sync/engine'
import { assertSandbox, SANDBOX } from './guard'

function memoryDb(): Db {
  const raw = new DatabaseSync(':memory:')
  return {
    select: async (sql: string, params: SqlValue[] = []) => raw.prepare(sql).all(...params) as unknown as Row[],
    batch: async (statements) => {
      raw.exec('BEGIN')
      try {
        for (const s of statements) raw.prepare(s.sql).run(...(s.params ?? []))
        raw.exec('COMMIT')
      }
      catch (e) {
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

  const threadsFor = (viewerLogin: string): ThreadView[] => deriveThreadViews({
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
    const target = replyTarget(before.thread, before.pr.nodeId, `e2e reply ${Date.now()}`, before.lastMessage)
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
    await engine.applyResolved(view.pr.key, view.thread.key, true)
    expect(plain(threadsFor(login), 'code').state).toBe('resolved')
    await engine.refresh(view.pr.key)
    expect(plain(threadsFor(login), 'code').state).toBe('resolved')

    expect(await adapter.setThreadResolved(view.thread.remoteId!, false)).toBe(false)
    await engine.applyResolved(view.pr.key, view.thread.key, false)
    await engine.refresh(view.pr.key)
    expect(plain(threadsFor(login), 'code').state).toBe('waiting')
  })
})
