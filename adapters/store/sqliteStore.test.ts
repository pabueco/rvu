import { DatabaseSync } from 'node:sqlite'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Inspection } from '../../core/actions/inspection'
import { endRun, startRun } from '../../core/actions/run'
import { newComment, sentInRound, type DocumentComment } from '../../core/documents/comments'
import { withOpened, type DocumentEntry } from '../../core/documents/documents'
import { item, newRun, report } from '../../core/testing/builders'
import { newConversation, newTurn, type Conversation } from '../../core/agents/conversation'
import type { Item } from '../../core/agents/reports'
import { newCommentDraft, newDraft, newEditDraft } from '../../core/drafts/drafts'
import { MARKED_UNREAD } from '../../core/domain/threadView'
import type { PullSnapshot } from '../../core/domain/types'
import type { Db, Row, SqlValue } from './db'
import { CACHE_VERSION, migrate, MIGRATIONS } from './migrations'
import { SqliteStore } from './sqliteStore'

function nodeDb(): Db & { raw: DatabaseSync } {
  const raw = new DatabaseSync(':memory:')
  return {
    raw,
    async select(sql: string, params: SqlValue[] = []) {
      return raw.prepare(sql).all(...params) as unknown as Row[]
    },
    async batch(statements) {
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

function snapshot(number: number, repo = 'o/r'): PullSnapshot {
  return {
    pr: {
      key: `${repo}#${number}`,
      nodeId: `n${number}`,
      repo,
      number,
      title: 't',
      url: '',
      author: null,
      isDraft: false,
      isCrossRepository: false,
      baseRef: 'main',
      baseOid: 'base',
      headRef: 'h',
      headOid: 'x',
      createdAt: 'c',
      updatedAt: 'u',
      assignees: [],
      labels: [],
      reviewRequests: [],
      status: 'open',
      merged: false,
      stats: null,
      signals: null,
    },
    threads: [],
    events: [],
    detailUpdatedAt: null,
    pushActivity: [],
    pushActivityHead: null,
  }
}

function closedSnapshot(number: number, updatedAt = '2026-01-01'): PullSnapshot {
  const { pr, ...rest } = snapshot(number)
  return { ...rest, pr: { ...pr, status: 'closed', updatedAt } }
}

const document = (id: string): DocumentEntry =>
  withOpened([], `/docs/${id}.md`, '2026-12-14T10:00:00Z', () => id, 'add').documents[0]!

const documentComment = (documentId: string, id: string): DocumentComment =>
  newComment({
    id,
    documentId,
    place: { start: 2, end: 6, quote: 'Plan', context: '# Plan' },
    body: 'Why?',
    now: '2026-12-14T11:00:00Z',
  })

/** A database as it was before the migration with this statement ran. */
async function databaseBefore(statement: string) {
  const db = nodeDb()
  const version = MIGRATIONS.findIndex(statements => statements.some(sql => sql.includes(statement)))
  for (const statements of MIGRATIONS.slice(0, version)) await db.batch(statements.map(sql => ({ sql })))
  await db.batch([{ sql: `PRAGMA user_version = ${version}` }])
  return db
}

describe('migrations', () => {
  it('reaches the latest schema and records it', async () => {
    const db = nodeDb()
    await migrate(db)
    const [row] = await db.select('PRAGMA user_version')
    expect(row!.user_version).toBe(MIGRATIONS.length)
  })

  it('is safe to run twice', async () => {
    const db = nodeDb()
    await migrate(db)
    await migrate(db)
    const [row] = await db.select('PRAGMA user_version')
    expect(row!.user_version).toBe(MIGRATIONS.length)
  })

  it('turns threads marked done as resolved into done', async () => {
    const db = nodeDb()
    for (const statements of MIGRATIONS.slice(0, 4)) await db.batch(statements.map(sql => ({ sql })))
    await db.batch([
      { sql: 'PRAGMA user_version = 4' },
      { sql: `INSERT INTO state_override (thread_key, state, at) VALUES ('T', 'resolved', 't1')` },
    ])

    await migrate(db)

    expect((await new SqliteStore(db).loadLocalState()).overrides).toEqual({ T: { state: 'done', at: 't1' } })
  })

  it('deletes reviews, findings and the questions about them, and keeps the other questions', async () => {
    const db = await databaseBefore('DROP TABLE agent_review')
    const lines = { subject: 'lines', side: 'new', startSide: 'new', start: 1, end: 2 }
    const region = { path: 'a.ts', at: 'head', start: 1, end: 2, firstLine: 'x', role: 'r', commit: 'h', changed: true }
    const question = (id: string, subject: { kind: string; [field: string]: unknown }) => {
      const answer = { text: 'because', regions: [region], at: '2026-12-01T10:05:00Z' }
      const turn = { ...newTurn(`${id}-t`, 'why?', '2026-12-01T10:00:00Z'), answer }
      const data = { id, prKey: 'o/r#1', subject, createdAt: turn.askedAt, readAt: null, turns: [turn] }
      return {
        sql: 'INSERT INTO agent_conversation (id, pr_key, data) VALUES (?, ?, ?)',
        params: [id, 'o/r#1', JSON.stringify(data)],
      }
    }
    await db.batch([
      { sql: `INSERT INTO agent_review (id, pr_key, data) VALUES ('r1', 'o/r#1', '{}')` },
      { sql: `INSERT INTO agent_finding (pr_key, key, data) VALUES ('o/r#1', 'f1', '{}')` },
      question('thread', { kind: 'thread', threadKey: 'o/r#1:t:finding' }),
      question('lines', { kind: 'lines', anchor: { path: 'a.ts', place: lines, commit: 'h' } }),
      question('item', { kind: 'item', itemKey: 'i1' }),
      question('finding', { kind: 'finding', findingKey: 'f1' }),
      question('part', { kind: 'part', reviewId: 'r1', partId: 'p1', title: 'Moves the helpers' }),
      { sql: `INSERT INTO setting (key, value) VALUES ('reviewTypes', '[]')` },
      { sql: `INSERT INTO setting (key, value) VALUES ('agentSegment', '"findings"')` },
      { sql: `INSERT INTO setting (key, value) VALUES ('reviewBots', '["coderabbitai"]')` },
    ])

    await migrate(db)

    const tables = await db.select(`SELECT name FROM sqlite_master WHERE name IN ('agent_review', 'agent_finding')`)
    expect(tables).toEqual([])

    const kept = await new SqliteStore(db).listConversations()
    expect(kept.map(({ id }) => id)).toEqual(['thread', 'lines', 'item'])
    for (const { turns } of kept) {
      expect(turns[0]!.answer!.references).toEqual([{ kind: 'lines', path: 'a.ts', at: 'head', start: 1, end: 2 }])
    }

    const settings = await db.select(`SELECT key FROM setting WHERE key != 'cache_version'`)
    expect(settings.map(({ key }) => key)).toEqual(['reviewBots'])
  })

  it('wipes the cache on a new cache version but keeps local state', async () => {
    const db = nodeDb()
    await migrate(db)
    const store = new SqliteStore(db)
    await store.addRepo('o/r')
    await store.putSnapshots([snapshot(1)])
    await store.setSyncMeta('o/r', { etag: 'e', lastFullAt: 1 })
    await db.batch([
      { sql: `UPDATE setting SET value = ? WHERE key = 'cache_version'`, params: [String(CACHE_VERSION - 1)] },
    ])

    await migrate(db)

    expect(await store.loadSnapshots()).toEqual([])
    expect((await store.getSyncMeta('o/r')).etag).toBeNull()
    expect(await store.listRepos()).toEqual(['o/r'])
  })

  it('leaves the cache alone when the version matches', async () => {
    const db = nodeDb()
    await migrate(db)
    const store = new SqliteStore(db)
    await store.putSnapshots([snapshot(1)])
    await migrate(db)
    expect(await store.loadSnapshots()).toHaveLength(1)
  })
})

describe('SqliteStore', () => {
  let db: ReturnType<typeof nodeDb>
  let store: SqliteStore

  beforeEach(async () => {
    db = nodeDb()
    await migrate(db)
    store = new SqliteStore(db, () => 42)
  })

  it('stores repos without duplicates', async () => {
    await store.addRepo('o/r')
    await store.addRepo('o/r')
    expect(await store.listRepos()).toEqual(['o/r'])
  })

  it('round-trips snapshots and replaces them on update', async () => {
    const s = snapshot(1)
    await store.putSnapshots([s])
    expect(await store.loadSnapshots()).toEqual([s])

    const changed = { ...s, pr: { ...s.pr, title: 'new', status: 'closed' as const } }
    await store.putSnapshots([changed])
    expect(await store.loadSnapshots()).toEqual([changed])
  })

  it('writes a batch of snapshots atomically', async () => {
    const bad = snapshot(2)
    ;(bad.pr as { headOid: string | null }).headOid = null // violates NOT NULL
    await expect(store.putSnapshots([snapshot(1), bad])).rejects.toThrow()
    expect(await store.loadSnapshots()).toEqual([])
  })

  it('removes everything for a repo, and only that repo', async () => {
    await store.addRepo('o/r')
    await store.addRepo('o/other')
    await store.putSnapshots([snapshot(1), snapshot(2, 'o/other')])
    await store.setSyncMeta('o/r', { etag: 'e', lastFullAt: 1 })
    await store.setSetting('stackNames:o/r', [{ name: 'A', prKeys: ['o/r#1'] }])
    await store.setSetting('stackNames:o/other', [{ name: 'B', prKeys: ['o/other#2'] }])
    await store.setFileSeen('o/r#1', 'a.ts', 'blob')
    await store.setFileSeen('o/other#2', 'a.ts', 'blob')
    await store.setSeenHeads('o/r#1', { last: { head: 'h1', at: 't1' }, before: null })
    await store.setSeenHeads('o/other#2', { last: { head: 'h2', at: 't2' }, before: null })

    await store.removeRepo('o/r')

    expect(await store.listRepos()).toEqual(['o/other'])
    expect((await store.loadSnapshots()).map(s => s.pr.repo)).toEqual(['o/other'])
    expect(await store.getSyncMeta('o/r')).toEqual({ etag: null, lastFullAt: 0 })
    expect(await store.getSetting('stackNames:o/r')).toBeNull()
    expect(await store.getSetting('stackNames:o/other')).toEqual([{ name: 'B', prKeys: ['o/other#2'] }])
    expect(await store.listFileSeen('o/r#1')).toEqual({})
    expect(await store.listFileSeen('o/other#2')).toEqual({ 'a.ts': 'blob' })
    expect(Object.keys(await store.loadSeenHeads())).toEqual(['o/other#2'])
  })

  it('keeps one seen mark per file, and forgets it', async () => {
    await store.setFileSeen('o/r#1', 'a.ts', 'one')
    await store.setFileSeen('o/r#1', 'a.ts', 'two')
    await store.setFileSeen('o/r#1', 'b.ts', 'removed')
    expect(await store.listFileSeen('o/r#1')).toEqual({ 'a.ts': 'two', 'b.ts': 'removed' })
    await store.setFileSeen('o/r#1', 'a.ts', null)
    expect(await store.listFileSeen('o/r#1')).toEqual({ 'b.ts': 'removed' })
  })

  it('round-trips seen heads, one pair per PR', async () => {
    await store.setSeenHeads('o/r#1', { last: { head: 'h1', at: 't1' }, before: null })
    await store.setSeenHeads('o/r#1', { last: { head: 'h2', at: 't2' }, before: { head: 'h1', at: 't1' } })
    await store.setSeenHeads('o/r#2', { last: { head: 'h3', at: 't3' }, before: null })

    expect(await store.loadSeenHeads()).toEqual({
      'o/r#1': { last: { head: 'h2', at: 't2' }, before: { head: 'h1', at: 't1' } },
      'o/r#2': { last: { head: 'h3', at: 't3' }, before: null },
    })
  })

  it('defaults sync meta and updates it', async () => {
    expect(await store.getSyncMeta('o/r')).toEqual({ etag: null, lastFullAt: 0 })
    await store.setSyncMeta('o/r', { etag: 'e', lastFullAt: 5 })
    await store.setSyncMeta('o/r', { etag: null, lastFullAt: 6 })
    expect(await store.getSyncMeta('o/r')).toEqual({ etag: null, lastFullAt: 6 })
  })

  it('keeps a thread marked unread as such', async () => {
    await store.markRead('T', 't1')
    await store.markRead('T', MARKED_UNREAD)
    expect((await store.loadLocalState()).readThrough).toEqual({ T: MARKED_UNREAD })
  })

  it('round-trips local state', async () => {
    await store.addRepo('o/r')
    await store.markRead('T', 't1')
    await store.markRead('T', 't2')
    await store.setOverride('T', { state: 'done', at: 't3' })
    await store.setOverride('U', { state: 'quiet', at: 't4' })
    await store.setOverride('U', null)
    await store.addSentLink('T', 't5')
    expect(await store.loadLocalState()).toEqual({
      repoAddedAt: { 'o/r': new Date(42).toISOString() },
      readThrough: { T: 't2' },
      overrides: { T: { state: 'done', at: 't3' } },
      sentReplies: { T: 't5' },
    })
  })

  it('round-trips drafts, and they survive a restart of the store', async () => {
    const draft = {
      ...newDraft('T', 'o/r#1', 't1'),
      body: 'hello',
      resolveOnSend: true,
      review: 'approve' as const,
      status: 'queued' as const,
      mode: 'after_push' as const,
      queuedAtHead: 'h',
      queuedAtStats: { additions: 1, deletions: 2, changedFiles: 3 },
    }
    await store.saveDraft(draft)
    expect(await new SqliteStore(db).listDrafts()).toEqual([draft])

    await store.saveDraft({ ...draft, body: 'changed', error: 'oops', queuedAtStats: null })
    expect(await store.listDrafts()).toEqual([{ ...draft, body: 'changed', error: 'oops', queuedAtStats: null }])

    await store.deleteDraft('T')
    expect(await store.listDrafts()).toEqual([])
  })

  it('round-trips where a new comment goes', async () => {
    const anchor = {
      path: 'a.ts',
      place: { subject: 'lines' as const, side: 'old' as const, startSide: 'old' as const, start: 2, end: 5 },
      commit: 'h1',
    }
    const draft = newCommentDraft('o/r#1', 'x1', anchor, 't1')
    await store.saveDraft(draft)
    expect(await store.listDrafts()).toEqual([draft])
  })

  it('round-trips an edit draft', async () => {
    const edit = {
      messageId: 'c1',
      remote: { kind: 'pull' as const, id: 'PR1', can: { edit: true, delete: false, react: true } },
      threadKey: 'o/r#1:main',
      original: 'Old',
    }
    const draft = { ...newEditDraft('o/r#1', edit, 't1'), body: 'New' }
    await store.saveDraft(draft)
    expect(await new SqliteStore(db).listDrafts()).toEqual([draft])
  })

  it('lists drafts oldest first', async () => {
    await store.saveDraft(newDraft('B', 'p', 't2'))
    await store.saveDraft(newDraft('A', 'p', 't1'))
    expect((await store.listDrafts()).map(d => d.threadKey)).toEqual(['A', 'B'])
  })

  it('prunes old closed PRs, unless they have a draft', async () => {
    await store.putSnapshots([
      closedSnapshot(1, '2026-01-01'),
      closedSnapshot(2, '2026-09-01'),
      closedSnapshot(3, '2026-01-01'),
      { ...snapshot(4), pr: { ...snapshot(4).pr, updatedAt: '2026-01-01' } },
    ])
    await store.saveDraft(newDraft('T', 'o/r#3', 't'))
    await store.setFileSeen('o/r#1', 'a.ts', 'blob')
    await store.setFileSeen('o/r#2', 'a.ts', 'blob')
    await store.setSeenHeads('o/r#1', { last: { head: 'h1', at: 't1' }, before: null })
    await store.setSeenHeads('o/r#2', { last: { head: 'h2', at: 't2' }, before: null })

    await store.pruneClosed('2026-06-01')

    expect((await store.loadSnapshots()).map(s => s.pr.number).sort()).toEqual([2, 3, 4])
    expect(await store.listFileSeen('o/r#1')).toEqual({})
    expect(await store.listFileSeen('o/r#2')).toEqual({ 'a.ts': 'blob' })
    expect(Object.keys(await store.loadSeenHeads())).toEqual(['o/r#2'])
  })

  describe('conversations', () => {
    const conversation = (id: string, prKey: string, question = 'why?'): Conversation =>
      newConversation(
        id,
        prKey,
        { kind: 'thread', threadKey: `${prKey}:t:1` },
        newTurn(`${id}-t`, question, '2026-12-01T10:00:00Z'),
      )

    it('round-trips a conversation', async () => {
      const saved = conversation('c1', 'o/r#1')
      saved.turns[0]!.answer = {
        text: 'because',
        references: [{ kind: 'lines', path: 'a.ts', at: 'head', start: 1, end: 2 }],
        at: '2026-12-01T10:05:00Z',
      }

      await store.saveConversation(saved)

      expect(await store.listConversations()).toEqual([saved])
    })

    it("reads an earlier version's answer, whose code was in regions", async () => {
      const saved = conversation('c1', 'o/r#1')
      const region = {
        path: 'a.ts',
        at: 'head',
        start: 1,
        end: 2,
        firstLine: 'x',
        role: 'r',
        commit: 'h',
        changed: true,
      }
      const answer = { text: 'because', regions: [region], at: '2026-12-01T10:05:00Z' }
      await store.saveConversation({ ...saved, turns: [{ ...saved.turns[0]!, answer }] } as unknown as Conversation)

      expect((await store.listConversations())[0]!.turns[0]!.answer).toEqual({
        text: 'because',
        references: [{ kind: 'lines', path: 'a.ts', at: 'head', start: 1, end: 2 }],
        at: '2026-12-01T10:05:00Z',
      })
    })

    it('replaces a conversation saved again', async () => {
      await store.saveConversation(conversation('c1', 'o/r#1', 'first'))
      await store.saveConversation(conversation('c1', 'o/r#1', 'second'))

      expect((await store.listConversations()).map(c => c.turns[0]!.question)).toEqual(['second'])
    })

    it('deletes a conversation', async () => {
      await store.saveConversation(conversation('c1', 'o/r#1'))
      await store.saveConversation(conversation('c2', 'o/r#1'))

      await store.deleteConversation('c1')

      expect((await store.listConversations()).map(c => c.id)).toEqual(['c2'])
    })

    it("goes with its repo's removal, and only that repo's", async () => {
      await store.saveConversation(conversation('c1', 'o/r#1'))
      await store.saveConversation(conversation('c2', 'o/s#1'))

      await store.removeRepo('o/r')

      expect((await store.listConversations()).map(c => c.id)).toEqual(['c2'])
    })

    it('goes with a pruned closed PR', async () => {
      await store.putSnapshots([closedSnapshot(1), closedSnapshot(2)])
      await store.saveConversation(conversation('c1', 'o/r#1'))
      await store.saveConversation(conversation('c2', 'o/r#3'))

      await store.pruneClosed('2026-06-01')

      expect((await store.listConversations()).map(c => c.id)).toEqual(['c2'])
    })
  })

  describe('reports and items', () => {
    const keysOf = (records: { prKey: string; key: string }[]) => records.map(({ prKey, key }) => `${prKey} ${key}`)

    it('lists an item saved with an agent’s done answer as a response', async () => {
      const old = item({ answer: { kind: 'done', note: 'soon', at: '2026-12-12T11:00:00Z' } })
      const stored = { ...old, answer: { ...old.answer, by: { name: 'Codex', note: 'Fixed' } }, responses: undefined }
      await store.saveItem(stored as unknown as Item)

      expect(await store.listItems()).toMatchObject([
        {
          answer: { kind: 'agree', note: 'soon' },
          responses: [{ agent: { id: null, name: 'Codex' }, kind: 'done', note: 'Fixed' }],
        },
      ])
    })

    it('a report and an item come back as they were, and saving again replaces them', async () => {
      const savedItem = item({
        answer: { kind: 'agree', note: 'soon', at: '2026-12-12T11:00:00Z' },
        draft: { threadKey: 'd1', createdAt: '2026-12-12T11:00:00Z' },
      })
      await store.saveReport(report())
      await store.saveItem(savedItem)

      expect(await store.listReports()).toEqual([report()])
      expect(await store.listItems()).toEqual([savedItem])

      await store.saveReport(report({ title: 'Second look' }))
      await store.saveItem({ ...savedItem, title: 'Other title' })

      expect((await store.listReports()).map(({ title }) => title)).toEqual(['Second look'])
      expect((await store.listItems()).map(({ title }) => title)).toEqual(['Other title'])
    })

    it('lists items in the order they were reported, also after one changed', async () => {
      for (const key of ['i1', 'i2', 'i10']) await store.saveItem(item({ key }))
      await store.saveItem(item({ key: 'i1', title: 'Changed' }))

      expect((await store.listItems()).map(({ key }) => key)).toEqual(['i1', 'i2', 'i10'])
    })

    it('deleting a report takes its items and no others, and keeps their keys as used', async () => {
      await store.saveReport(report({ key: 'r1' }))
      await store.saveReport(report({ key: 'r2' }))
      await store.saveReport(report({ key: 'r1', prKey: 'o/r#2' }))
      await store.saveItem(item({ key: 'i1', reportKey: 'r1' }))
      await store.saveItem(item({ key: 'i2', reportKey: 'r2' }))
      await store.saveItem(item({ key: 'i1', reportKey: 'r1', prKey: 'o/r#2' }))

      await store.deleteReport('o/r#1', 'r1')

      expect(keysOf(await store.listReports()).sort()).toEqual(['o/r#1 r2', 'o/r#2 r1'])
      expect(keysOf(await store.listItems()).sort()).toEqual(['o/r#1 i2', 'o/r#2 i1'])
      expect(keysOf(await store.listUsedKeys()).sort()).toEqual(['o/r#1 i1', 'o/r#1 r1'])
    })

    it('deletes a report again that a late save brought back', async () => {
      const saveBoth = async () => {
        await store.saveReport(report())
        await store.saveItem(item())
      }
      await saveBoth()
      await store.deleteReport('o/r#1', 'r1')
      await saveBoth()

      await store.deleteReport('o/r#1', 'r1')

      expect(await store.listReports()).toEqual([])
      expect(await store.listItems()).toEqual([])
      expect(keysOf(await store.listUsedKeys()).sort()).toEqual(['o/r#1 i1', 'o/r#1 r1'])
    })

    /** On each PR a report with an item, and another that was deleted. */
    async function seedReports(prKeys: string[]) {
      for (const prKey of prKeys) {
        await store.saveReport(report({ prKey, key: 'r1' }))
        await store.saveReport(report({ prKey, key: 'r2' }))
        await store.saveItem(item({ prKey, reportKey: 'r1' }))
        await store.deleteReport(prKey, 'r2')
      }
    }

    it("go with their repo's removal, and so do the used keys", async () => {
      await seedReports(['o/r#1', 'o/s#1'])

      await store.removeRepo('o/r')

      expect(keysOf(await store.listReports())).toEqual(['o/s#1 r1'])
      expect(keysOf(await store.listItems())).toEqual(['o/s#1 i1'])
      expect(keysOf(await store.listUsedKeys())).toEqual(['o/s#1 r2'])
    })

    it('go with a pruned closed PR, and so do the used keys', async () => {
      await store.putSnapshots([closedSnapshot(1)])
      await seedReports(['o/r#1', 'o/r#3'])

      await store.pruneClosed('2026-06-01')

      expect(keysOf(await store.listReports())).toEqual(['o/r#3 r1'])
      expect(keysOf(await store.listItems())).toEqual(['o/r#3 i1'])
      expect(keysOf(await store.listUsedKeys())).toEqual(['o/r#3 r2'])
    })
  })

  describe('inspections', () => {
    const inspectionOf = (prKey: string, runId: string | null = null): Inspection => ({
      prKey,
      at: '2026-12-20T10:00:00Z',
      head: 'h1',
      steps: [{ actionId: 'behavior', name: 'Behavior', runId, checkRunId: null }],
    })

    it('keeps the newest of each PR', async () => {
      await store.saveInspection(inspectionOf('o/r#1'))
      await store.saveInspection(inspectionOf('o/r#2'))
      await store.saveInspection(inspectionOf('o/r#1', 'run-1'))

      expect(await store.listInspections()).toEqual([inspectionOf('o/r#1', 'run-1'), inspectionOf('o/r#2')])
    })

    it("go with their repo's removal and a pruned closed PR", async () => {
      await store.putSnapshots([closedSnapshot(1)])
      for (const prKey of ['o/r#1', 'o/r#3', 'o/s#1']) await store.saveInspection(inspectionOf(prKey))

      await store.pruneClosed('2026-06-01')
      await store.removeRepo('o/s')

      expect((await store.listInspections()).map(({ prKey }) => prKey)).toEqual(['o/r#3'])
    })
  })

  it('remembers what it has notified about', async () => {
    await store.recordNotified({ A: 'm1', B: 'm2' })
    await store.recordNotified({ A: 'm3' })
    await store.recordNotified({})
    expect(await store.loadNotified()).toEqual({ A: 'm3', B: 'm2' })
  })

  it('round-trips runs in every state, newest first', async () => {
    const action = newRun({ mode: 'terminal', prTitle: 'Fix it' })
    const running = startRun(action, 'r1', '2026-11-09T10:00:00Z')
    const failed = endRun(
      startRun(action, 'r2', '2026-11-09T10:01:00Z'),
      { status: 'failed', at: '2026-11-09T10:02:00Z', exitCode: 2, error: null },
      false,
    )
    const unstarted = endRun(
      startRun(action, 'r3', '2026-11-09T10:03:00Z'),
      { status: 'failed', at: '2026-11-09T10:03:00Z', exitCode: null, error: 'no folder' },
      false,
    )
    const cancelled = {
      ...endRun(
        startRun(action, 'r4', '2026-11-09T10:04:00Z'),
        { status: 'cancelled', at: '2026-11-09T10:05:00Z' },
        false,
      ),
      dismissed: true,
    }

    await store.saveRuns([running, failed, unstarted, cancelled])

    expect(await store.listRuns()).toEqual([cancelled, unstarted, failed, running])
  })

  it('keeps what a run was given and where it ran', async () => {
    const run = startRun(
      newRun({
        folder: '/code/web',
        agent: { id: 'claude', name: 'Claude Code', sessionId: null },
        note: 'Mind the cache',
        items: [
          { kind: 'comment', key: 'o/r#1:c1' },
          { kind: 'item', key: 'i1' },
        ],
        code: { base: 'b1', head: 'h1', snapshot: false },
      }),
      'r1',
      '2026-11-09T10:00:00Z',
    )
    await store.saveRuns([run])
    expect(await store.listRuns()).toEqual([run])
  })

  it('reads a run saved before runs kept the code they read', async () => {
    const db = nodeDb()
    await migrate(db)
    const older = new SqliteStore(db)
    const run = startRun(newRun({ note: 'Be quick' }), 'r1', '2026-11-09T10:00:00Z')
    await older.saveRuns([run])
    await db.batch([{ sql: `UPDATE action_run SET input = json_remove(input, '$.code')` }])

    expect(await older.listRuns()).toEqual([run])
  })

  it('reads a run saved before runs kept their input', async () => {
    const db = await databaseBefore('action_run ADD COLUMN input')
    await db.batch([
      {
        sql: `INSERT INTO action_run (id, action_id, action_name, command, mode, pr_key, pr_title, started_at, dismissed)
              VALUES ('r1', 'a', 'Dev', 'pnpm dev', 'interactive', 'o/r#1', 'T', '2026-11-09T10:00:00Z', 0)`,
      },
    ])

    await migrate(db)

    expect(await new SqliteStore(db).listRuns()).toEqual([
      {
        id: 'r1',
        actionId: 'a',
        actionName: 'Dev',
        command: 'pnpm dev',
        mode: 'terminal',
        prKey: 'o/r#1',
        prTitle: 'T',
        folder: null,
        agent: null,
        note: '',
        items: [],
        code: null,
        ofInspection: false,
        startedAt: '2026-11-09T10:00:00Z',
        end: null,
        readAt: null,
        dismissed: false,
      },
    ])
  })

  it('updates and deletes runs', async () => {
    const run = startRun(newRun({ command: 'true' }), 'r1', '2026-11-09T10:00:00Z')
    await store.saveRuns([run])
    const ended = endRun(run, { status: 'succeeded', at: '2026-11-09T10:01:00Z' }, true)
    await store.saveRuns([ended])
    expect(await store.listRuns()).toEqual([ended])

    await store.deleteRuns(['r1'])
    await store.deleteRuns([])
    expect(await store.listRuns()).toEqual([])
  })

  it('round-trips documents and deletes them', async () => {
    const first = { ...document('d1'), title: 'First' }
    const second = document('d2')
    await store.saveDocument(first)
    await store.saveDocument(second)

    expect(await store.listDocuments()).toEqual([first, second])

    const reopened = { ...first, openedAt: '2026-12-14T12:00:00Z' }
    await store.saveDocument(reopened)
    expect(await store.listDocuments()).toEqual([reopened, second])

    await store.deleteDocument('d1')
    expect(await store.listDocuments()).toEqual([second])
  })

  it('lists a document saved before documents had comments', async () => {
    const { id, path, title, addedAt, openedAt } = document('d1')
    await db.batch([
      {
        sql: 'INSERT INTO document (id, path, data) VALUES (?, ?, ?)',
        params: [id, path, JSON.stringify({ title, addedAt, openedAt })],
      },
    ])

    expect(await store.listDocuments()).toEqual([document('d1')])
  })

  it('round-trips the comments on documents', async () => {
    const first = documentComment('d1', 'c1')
    const second = documentComment('d1', 'c2')
    await store.saveDocumentComments([first, second])

    const edited = { ...first, body: 'Why not?' }
    await store.saveDocumentComments([edited])
    expect(await store.listDocumentComments()).toEqual(expect.arrayContaining([edited, second]))

    await store.deleteDocumentComment('d1', 'c1')
    expect(await store.listDocumentComments()).toEqual([second])
  })

  const documentRounds = async () =>
    (await db.select('SELECT document_id, round, data FROM document_round')).map(row => ({
      documentId: row.document_id,
      round: row.round,
      data: JSON.parse(String(row.data)) as unknown,
    }))

  it('saves a round with its text, the document and the comments sent in it', async () => {
    const comment = documentComment('d1', 'c1')
    await store.saveDocument(document('d1'))
    await store.saveDocumentComments([comment])

    const copiedAt = '2026-12-14T12:00:00Z'
    const sentDocument = { ...document('d1'), lastRound: { round: 1, copiedAt } }
    const sent = sentInRound([comment], 1, copiedAt)
    await store.saveDocumentRound({ documentId: 'd1', round: 1, text: '# Plan', copiedAt }, sentDocument, sent)

    expect(await store.listDocuments()).toEqual([sentDocument])
    expect(await store.listDocumentComments()).toEqual(sent)
    expect(await documentRounds()).toEqual([{ documentId: 'd1', round: 1, data: { text: '# Plan', copiedAt } }])
  })

  it('lists each document’s newest round', async () => {
    const roundOf = (documentId: string, round: number, text: string) => ({
      documentId,
      round,
      text,
      copiedAt: `2026-12-14T12:0${round}:00Z`,
    })
    const rounds = [roundOf('d1', 1, 'First'), roundOf('d1', 2, 'Second'), roundOf('d2', 1, 'Other')]
    for (const round of rounds) await store.saveDocumentRound(round, document(round.documentId), [])

    const last = await store.listLastDocumentRounds()

    expect(last).toHaveLength(2)
    expect(last).toEqual(expect.arrayContaining([rounds[1], rounds[2]]))
  })

  it('saves a revision’s document and comments together', async () => {
    await store.saveDocument(document('d1'))
    await store.saveDocumentComments([documentComment('d1', 'c1'), documentComment('d1', 'c2')])
    const revised = { ...document('d1'), seenText: 'New.\n\n# Plan', unread: true }
    const moved = { ...documentComment('d1', 'c1'), body: 'Moved' }

    await store.saveDocumentRevision(revised, [moved])

    expect(await store.listDocuments()).toEqual([revised])
    expect(await store.listDocumentComments()).toEqual(expect.arrayContaining([moved, documentComment('d1', 'c2')]))
  })

  it('deletes a document with its comments and rounds, and nothing of another one', async () => {
    const copiedAt = '2026-12-14T12:00:00Z'
    for (const id of ['d1', 'd2']) {
      const round = { documentId: id, round: 1, text: '# Plan', copiedAt }
      await store.saveDocumentRound(round, document(id), [documentComment(id, 'c1')])
    }

    await store.deleteDocument('d1')

    expect(await store.listDocumentComments()).toEqual([documentComment('d2', 'c1')])
    expect(await documentRounds()).toMatchObject([{ documentId: 'd2' }])
  })

  it('round-trips settings', async () => {
    expect(await store.getSetting('x')).toBeNull()
    await store.setSetting('x', { a: 1 })
    expect(await store.getSetting('x')).toEqual({ a: 1 })
  })
})
