import type { StateOverride, ThreadState } from '../../core/domain/threadState'
import type { LocalState } from '../../core/domain/threadView'
import type { Draft, DraftMode, DraftStatus, PrStats } from '../../core/drafts/drafts'
import type { PullSnapshot, ReviewVerdict } from '../../core/domain/types'
import type { Store, SyncMeta } from '../../core/sync/interfaces'
import type { Db, SqlValue } from './db'

const text = (v: SqlValue | undefined) => (v === null || v === undefined ? null : String(v))

export class SqliteStore implements Store {
  constructor(
    private readonly db: Db,
    private readonly now: () => number = Date.now,
  ) {}

  async listRepos(): Promise<string[]> {
    const rows = await this.db.select('SELECT key FROM repo ORDER BY added_at, key')
    return rows.map(r => String(r.key))
  }

  async addRepo(repo: string) {
    await this.db.batch([{
      sql: 'INSERT INTO repo (key, added_at) VALUES (?, ?) ON CONFLICT (key) DO NOTHING',
      params: [repo, this.now()],
    }])
  }

  async removeRepo(repo: string) {
    await this.db.batch([
      { sql: 'DELETE FROM repo WHERE key = ?', params: [repo] },
      { sql: 'DELETE FROM pr_snapshot WHERE repo = ?', params: [repo] },
      { sql: 'DELETE FROM sync_meta WHERE repo = ?', params: [repo] },
      { sql: 'DELETE FROM setting WHERE key = ?', params: [`stackNames:${repo}`] },
    ])
  }

  async loadSnapshots(): Promise<PullSnapshot[]> {
    const rows = await this.db.select('SELECT doc FROM pr_snapshot')
    return rows.map(r => JSON.parse(String(r.doc)) as PullSnapshot)
  }

  async putSnapshots(snapshots: PullSnapshot[]) {
    if (!snapshots.length) return
    await this.db.batch(snapshots.map(s => ({
      sql: `INSERT INTO pr_snapshot (pr_key, repo, number, updated_at, head_oid, status, doc)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (pr_key) DO UPDATE SET
              updated_at = excluded.updated_at,
              head_oid = excluded.head_oid,
              status = excluded.status,
              doc = excluded.doc`,
      params: [s.pr.key, s.pr.repo, s.pr.number, s.pr.updatedAt, s.pr.headOid, s.pr.status, JSON.stringify(s)],
    })))
  }

  /**
   * Forgets closed PRs nobody needs any more. Keeps those with a draft, so an
   * unsent reply stays visible rather than vanishing.
   */
  async pruneClosed(before: string) {
    await this.db.batch([{
      sql: `DELETE FROM pr_snapshot
            WHERE status = 'closed' AND updated_at < ?
              AND pr_key NOT IN (SELECT pr_key FROM draft)`,
      params: [before],
    }])
  }

  async getSyncMeta(repo: string): Promise<SyncMeta> {
    const [row] = await this.db.select('SELECT etag, last_full_at FROM sync_meta WHERE repo = ?', [repo])
    if (!row) return { etag: null, lastFullAt: 0 }
    return { etag: row.etag === null ? null : String(row.etag), lastFullAt: Number(row.last_full_at) }
  }

  async setSyncMeta(repo: string, meta: SyncMeta) {
    await this.db.batch([{
      sql: `INSERT INTO sync_meta (repo, etag, last_full_at) VALUES (?, ?, ?)
            ON CONFLICT (repo) DO UPDATE SET etag = excluded.etag, last_full_at = excluded.last_full_at`,
      params: [repo, meta.etag, meta.lastFullAt],
    }])
  }

  async loadLocalState(): Promise<LocalState> {
    const [repos, markers, overrides, links] = await Promise.all([
      this.db.select('SELECT key, added_at FROM repo'),
      this.db.select('SELECT thread_key, read_through FROM read_marker'),
      this.db.select('SELECT thread_key, state, at FROM state_override'),
      this.db.select('SELECT thread_key, at FROM sent_link'),
    ])
    return {
      repoAddedAt: Object.fromEntries(repos.map(r => [String(r.key), new Date(Number(r.added_at)).toISOString()])),
      readThrough: Object.fromEntries(markers.map(r => [String(r.thread_key), String(r.read_through)])),
      overrides: Object.fromEntries(overrides.map(r => [
        String(r.thread_key),
        { state: String(r.state) as ThreadState, at: String(r.at) },
      ])),
      sentReplies: Object.fromEntries(links.map(r => [String(r.thread_key), String(r.at)])),
    }
  }

  async markRead(threadKey: string, readThrough: string) {
    await this.db.batch([{
      sql: `INSERT INTO read_marker (thread_key, read_through) VALUES (?, ?)
            ON CONFLICT (thread_key) DO UPDATE SET read_through = excluded.read_through`,
      params: [threadKey, readThrough],
    }])
  }

  async setOverride(threadKey: string, override: StateOverride | null) {
    await this.db.batch([override
      ? {
          sql: `INSERT INTO state_override (thread_key, state, at) VALUES (?, ?, ?)
                ON CONFLICT (thread_key) DO UPDATE SET state = excluded.state, at = excluded.at`,
          params: [threadKey, override.state, override.at],
        }
      : { sql: 'DELETE FROM state_override WHERE thread_key = ?', params: [threadKey] }])
  }

  async addSentLink(threadKey: string, at: string) {
    await this.db.batch([{
      sql: `INSERT INTO sent_link (thread_key, at) VALUES (?, ?)
            ON CONFLICT (thread_key) DO UPDATE SET at = excluded.at`,
      params: [threadKey, at],
    }])
  }

  async listDrafts(): Promise<Draft[]> {
    const rows = await this.db.select('SELECT * FROM draft ORDER BY created_at')
    return rows.map(r => ({
      threadKey: String(r.thread_key),
      prKey: String(r.pr_key),
      body: String(r.body),
      mode: String(r.mode) as DraftMode,
      resolveOnSend: Number(r.resolve_on_send) === 1,
      review: text(r.review) as ReviewVerdict | null,
      status: String(r.status) as DraftStatus,
      queuedAtHead: text(r.queued_at_head),
      queuedAtStats: r.queued_at_stats ? JSON.parse(String(r.queued_at_stats)) as PrStats : null,
      sendingAt: text(r.sending_at),
      postedAt: text(r.posted_at),
      error: text(r.error),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }))
  }

  async saveDraft(d: Draft) {
    await this.db.batch([{
      sql: `INSERT OR REPLACE INTO draft (
              thread_key, pr_key, body, mode, resolve_on_send, review, status, queued_at_head,
              queued_at_stats, sending_at, posted_at, error, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params: [
        d.threadKey, d.prKey, d.body, d.mode, d.resolveOnSend ? 1 : 0, d.review, d.status, d.queuedAtHead,
        d.queuedAtStats ? JSON.stringify(d.queuedAtStats) : null, d.sendingAt, d.postedAt, d.error,
        d.createdAt, d.updatedAt,
      ],
    }])
  }

  async deleteDraft(threadKey: string) {
    await this.db.batch([{ sql: 'DELETE FROM draft WHERE thread_key = ?', params: [threadKey] }])
  }

  async loadNotified(): Promise<Record<string, string>> {
    const rows = await this.db.select('SELECT thread_key, fingerprint FROM notified')
    return Object.fromEntries(rows.map(r => [String(r.thread_key), String(r.fingerprint)]))
  }

  async recordNotified(entries: Record<string, string>) {
    const statements = Object.entries(entries).map(([threadKey, fingerprint]) => ({
      sql: `INSERT INTO notified (thread_key, fingerprint) VALUES (?, ?)
            ON CONFLICT (thread_key) DO UPDATE SET fingerprint = excluded.fingerprint`,
      params: [threadKey, fingerprint],
    }))
    if (statements.length) await this.db.batch(statements)
  }

  async getSetting<T>(key: string): Promise<T | null> {
    const [row] = await this.db.select('SELECT value FROM setting WHERE key = ?', [key])
    return row ? JSON.parse(String(row.value)) as T : null
  }

  async setSetting(key: string, value: unknown) {
    await this.db.batch([{
      sql: `INSERT INTO setting (key, value) VALUES (?, ?)
            ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      params: [key, JSON.stringify(value)],
    }])
  }
}
