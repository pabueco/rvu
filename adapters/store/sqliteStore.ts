import type { ActionMode } from '../../core/actions/action'
import type { ActionRun, RunEnd } from '../../core/actions/run'
import { storedConversation, type Conversation } from '../../core/agents/conversation'
import type { Finding } from '../../core/agents/findings'
import type { Item, Report } from '../../core/agents/reports'
import type { Review } from '../../core/agents/review'
import type { SeenHeads } from '../../core/domain/startingPoint'
import type { StateOverride, ThreadState } from '../../core/domain/threadState'
import type { LocalState } from '../../core/domain/threadView'
import type { DocumentComment, DocumentRound } from '../../core/documents/comments'
import { NO_COMMENTS, type DocumentEntry } from '../../core/documents/documents'
import type { Draft, DraftMode, DraftStatus, EditTarget, PrStats } from '../../core/drafts/drafts'
import type { NewCommentAnchor, PullSnapshot, ReviewVerdict } from '../../core/domain/types'
import type { Store, SyncMeta } from '../../core/sync/interfaces'
import type { Db, SqlValue, Statement } from './db'

const text = (v: SqlValue | undefined) => (v === null || v === undefined ? null : String(v))

/** What belongs to a PR and goes with it. */
const PR_TABLES = [
  'file_seen',
  'seen_head',
  'agent_conversation',
  'agent_review',
  'agent_finding',
  'agent_report',
  'agent_item',
  'agent_used_key',
]

/** What a run was given, and whether it reported. */
type RunInput = Pick<ActionRun, 'folder' | 'agent' | 'note' | 'items' | 'code' | 'reported'>

const NO_INPUT: RunInput = { folder: null, agent: null, note: '', items: [], code: null, reported: false }

/** Kept as JSON. Runs from before something in it was kept don't have that. */
function runInput(row: Record<string, SqlValue>): RunInput {
  if (row.input === null || row.input === undefined) return NO_INPUT
  return { ...NO_INPUT, ...(JSON.parse(String(row.input)) as Partial<RunInput>) }
}

/** A run's end is spread over columns, so each status only reads the ones it has. */
function runEnd(row: Record<string, SqlValue>): RunEnd | null {
  const at = String(row.ended_at)
  switch (row.end_status) {
    case 'succeeded':
      return { status: 'succeeded', at }
    case 'cancelled':
      return { status: 'cancelled', at }
    case 'interrupted':
      return { status: 'interrupted', at }
    case 'failed':
      return {
        status: 'failed',
        at,
        exitCode: row.exit_code === null ? null : Number(row.exit_code),
        error: text(row.error),
      }
    default:
      return null
  }
}

const saveDocument = ({ id, path, ...rest }: DocumentEntry): Statement => ({
  sql: `INSERT INTO document (id, path, data) VALUES (?, ?, ?)
        ON CONFLICT (id) DO UPDATE SET path = excluded.path, data = excluded.data`,
  params: [id, path, JSON.stringify(rest)],
})

const saveDocumentComment = ({ id, documentId, ...rest }: DocumentComment): Statement => ({
  sql: 'INSERT OR REPLACE INTO document_comment (document_id, id, data) VALUES (?, ?, ?)',
  params: [documentId, id, JSON.stringify(rest)],
})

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
    await this.db.batch([
      {
        sql: 'INSERT INTO repo (key, added_at) VALUES (?, ?) ON CONFLICT (key) DO NOTHING',
        params: [repo, this.now()],
      },
    ])
  }

  async removeRepo(repo: string) {
    await this.db.batch([
      { sql: 'DELETE FROM repo WHERE key = ?', params: [repo] },
      { sql: 'DELETE FROM pr_snapshot WHERE repo = ?', params: [repo] },
      { sql: 'DELETE FROM sync_meta WHERE repo = ?', params: [repo] },
      { sql: 'DELETE FROM setting WHERE key = ?', params: [`stackNames:${repo}`] },
      ...PR_TABLES.map(table => ({
        sql: `DELETE FROM ${table} WHERE substr(pr_key, 1, ?) = ?`,
        params: [repo.length + 1, `${repo}#`],
      })),
    ])
  }

  async loadSnapshots(): Promise<PullSnapshot[]> {
    const rows = await this.db.select('SELECT doc FROM pr_snapshot')
    return rows.map(r => JSON.parse(String(r.doc)) as PullSnapshot)
  }

  async putSnapshots(snapshots: PullSnapshot[]) {
    if (!snapshots.length) return
    await this.db.batch(
      snapshots.map(s => ({
        sql: `INSERT INTO pr_snapshot (pr_key, repo, number, updated_at, head_oid, status, doc)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT (pr_key) DO UPDATE SET
              updated_at = excluded.updated_at,
              head_oid = excluded.head_oid,
              status = excluded.status,
              doc = excluded.doc`,
        params: [s.pr.key, s.pr.repo, s.pr.number, s.pr.updatedAt, s.pr.headOid, s.pr.status, JSON.stringify(s)],
      })),
    )
  }

  /**
   * Forgets closed PRs nobody needs any more. Keeps those with a draft, so an
   * unsent reply stays visible rather than vanishing.
   */
  async pruneClosed(before: string) {
    const pruned = `SELECT pr_key FROM pr_snapshot
                    WHERE status = 'closed' AND updated_at < ?
                      AND pr_key NOT IN (SELECT pr_key FROM draft)`
    await this.db.batch([
      ...PR_TABLES.map(table => ({ sql: `DELETE FROM ${table} WHERE pr_key IN (${pruned})`, params: [before] })),
      { sql: `DELETE FROM pr_snapshot WHERE pr_key IN (${pruned})`, params: [before] },
    ])
  }

  /** The content each path was marked seen at, for content the host doesn't have. */
  async listFileSeen(prKey: string): Promise<Record<string, string>> {
    const rows = await this.db.select('SELECT path, content_key FROM file_seen WHERE pr_key = ?', [prKey])
    return Object.fromEntries(rows.map(r => [String(r.path), String(r.content_key)]))
  }

  /** Null forgets the path's mark. */
  async setFileSeen(prKey: string, path: string, contentKey: string | null) {
    await this.db.batch([
      contentKey
        ? {
            sql: `INSERT INTO file_seen (pr_key, path, content_key, seen_at) VALUES (?, ?, ?, ?)
                ON CONFLICT (pr_key, path) DO UPDATE SET content_key = excluded.content_key, seen_at = excluded.seen_at`,
            params: [prKey, path, contentKey, this.now()],
          }
        : { sql: 'DELETE FROM file_seen WHERE pr_key = ? AND path = ?', params: [prKey, path] },
    ])
  }

  /** The heads each PR was seen at, by PR. */
  async loadSeenHeads(): Promise<Record<string, SeenHeads>> {
    const rows = await this.db.select('SELECT pr_key, last_head, last_at, before_head, before_at FROM seen_head')
    return Object.fromEntries(
      rows.map(r => [
        String(r.pr_key),
        {
          last: { head: String(r.last_head), at: String(r.last_at) },
          before: r.before_head === null ? null : { head: String(r.before_head), at: String(r.before_at) },
        },
      ]),
    )
  }

  async setSeenHeads(prKey: string, heads: SeenHeads) {
    await this.db.batch([
      {
        sql: `INSERT INTO seen_head (pr_key, last_head, last_at, before_head, before_at) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT (pr_key) DO UPDATE SET
              last_head = excluded.last_head,
              last_at = excluded.last_at,
              before_head = excluded.before_head,
              before_at = excluded.before_at`,
        params: [prKey, heads.last.head, heads.last.at, heads.before?.head ?? null, heads.before?.at ?? null],
      },
    ])
  }

  async getSyncMeta(repo: string): Promise<SyncMeta> {
    const [row] = await this.db.select('SELECT etag, last_full_at FROM sync_meta WHERE repo = ?', [repo])
    if (!row) return { etag: null, lastFullAt: 0 }
    return { etag: row.etag === null ? null : String(row.etag), lastFullAt: Number(row.last_full_at) }
  }

  async setSyncMeta(repo: string, meta: SyncMeta) {
    await this.db.batch([
      {
        sql: `INSERT INTO sync_meta (repo, etag, last_full_at) VALUES (?, ?, ?)
            ON CONFLICT (repo) DO UPDATE SET etag = excluded.etag, last_full_at = excluded.last_full_at`,
        params: [repo, meta.etag, meta.lastFullAt],
      },
    ])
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
      overrides: Object.fromEntries(
        overrides.map(r => [String(r.thread_key), { state: String(r.state) as ThreadState, at: String(r.at) }]),
      ),
      sentReplies: Object.fromEntries(links.map(r => [String(r.thread_key), String(r.at)])),
    }
  }

  async markRead(threadKey: string, readThrough: string) {
    await this.db.batch([
      {
        sql: `INSERT INTO read_marker (thread_key, read_through) VALUES (?, ?)
            ON CONFLICT (thread_key) DO UPDATE SET read_through = excluded.read_through`,
        params: [threadKey, readThrough],
      },
    ])
  }

  async setOverride(threadKey: string, override: StateOverride | null) {
    await this.db.batch([
      override
        ? {
            sql: `INSERT INTO state_override (thread_key, state, at) VALUES (?, ?, ?)
                ON CONFLICT (thread_key) DO UPDATE SET state = excluded.state, at = excluded.at`,
            params: [threadKey, override.state, override.at],
          }
        : { sql: 'DELETE FROM state_override WHERE thread_key = ?', params: [threadKey] },
    ])
  }

  async addSentLink(threadKey: string, at: string) {
    await this.db.batch([
      {
        sql: `INSERT INTO sent_link (thread_key, at) VALUES (?, ?)
            ON CONFLICT (thread_key) DO UPDATE SET at = excluded.at`,
        params: [threadKey, at],
      },
    ])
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
      queuedAtStats: r.queued_at_stats ? (JSON.parse(String(r.queued_at_stats)) as PrStats) : null,
      sendingAt: text(r.sending_at),
      postedAt: text(r.posted_at),
      error: text(r.error),
      anchor: r.anchor ? (JSON.parse(String(r.anchor)) as NewCommentAnchor) : null,
      edit: r.edit ? (JSON.parse(String(r.edit)) as EditTarget) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    }))
  }

  async saveDraft(d: Draft) {
    await this.db.batch([
      {
        sql: `INSERT OR REPLACE INTO draft (
              thread_key, pr_key, body, mode, resolve_on_send, review, status, queued_at_head,
              queued_at_stats, sending_at, posted_at, error, anchor, edit, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          d.threadKey,
          d.prKey,
          d.body,
          d.mode,
          d.resolveOnSend ? 1 : 0,
          d.review,
          d.status,
          d.queuedAtHead,
          d.queuedAtStats ? JSON.stringify(d.queuedAtStats) : null,
          d.sendingAt,
          d.postedAt,
          d.error,
          d.anchor ? JSON.stringify(d.anchor) : null,
          d.edit ? JSON.stringify(d.edit) : null,
          d.createdAt,
          d.updatedAt,
        ],
      },
    ])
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

  async listRuns(): Promise<ActionRun[]> {
    const rows = await this.db.select('SELECT * FROM action_run ORDER BY started_at DESC')
    return rows.map(r => ({
      id: String(r.id),
      actionId: String(r.action_id),
      actionName: String(r.action_name),
      command: String(r.command),
      mode: String(r.mode) as ActionMode,
      prKey: String(r.pr_key),
      prTitle: String(r.pr_title),
      ...runInput(r),
      startedAt: String(r.started_at),
      end: runEnd(r),
      readAt: text(r.read_at),
      dismissed: Number(r.dismissed) === 1,
    }))
  }

  async saveRuns(runs: ActionRun[]) {
    if (!runs.length) return
    await this.db.batch(
      runs.map(r => ({
        sql: `INSERT OR REPLACE INTO action_run (
              id, action_id, action_name, command, mode, pr_key, pr_title, started_at,
              end_status, ended_at, exit_code, error, read_at, dismissed, input
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          r.id,
          r.actionId,
          r.actionName,
          r.command,
          r.mode,
          r.prKey,
          r.prTitle,
          r.startedAt,
          r.end?.status ?? null,
          r.end?.at ?? null,
          r.end?.status === 'failed' ? r.end.exitCode : null,
          r.end?.status === 'failed' ? r.end.error : null,
          r.readAt,
          r.dismissed ? 1 : 0,
          JSON.stringify({
            folder: r.folder,
            agent: r.agent,
            note: r.note,
            items: r.items,
            code: r.code,
            reported: r.reported,
          } satisfies RunInput),
        ],
      })),
    )
  }

  async deleteRuns(ids: string[]) {
    if (!ids.length) return
    await this.db.batch(ids.map(id => ({ sql: 'DELETE FROM action_run WHERE id = ?', params: [id] })))
  }

  async listConversations(): Promise<Conversation[]> {
    const rows = await this.db.select('SELECT data FROM agent_conversation')
    return rows.map(r => storedConversation(JSON.parse(String(r.data))))
  }

  async saveConversation(conversation: Conversation) {
    await this.db.batch([
      {
        sql: 'INSERT OR REPLACE INTO agent_conversation (id, pr_key, data) VALUES (?, ?, ?)',
        params: [conversation.id, conversation.prKey, JSON.stringify(conversation)],
      },
    ])
  }

  async deleteConversation(id: string) {
    await this.db.batch([{ sql: 'DELETE FROM agent_conversation WHERE id = ?', params: [id] }])
  }

  async listDocuments(): Promise<DocumentEntry[]> {
    const rows = await this.db.select('SELECT id, path, data FROM document')
    return rows.map(r => {
      const rest = JSON.parse(String(r.data)) as Omit<DocumentEntry, 'id' | 'path'>
      // Documents saved before they had comments lack these fields.
      return { id: String(r.id), path: String(r.path), ...NO_COMMENTS, ...rest }
    })
  }

  async saveDocument(document: DocumentEntry) {
    await this.db.batch([saveDocument(document)])
  }

  /** With its comments and rounds. */
  async deleteDocument(id: string) {
    await this.db.batch([
      { sql: 'DELETE FROM document WHERE id = ?', params: [id] },
      { sql: 'DELETE FROM document_comment WHERE document_id = ?', params: [id] },
      { sql: 'DELETE FROM document_round WHERE document_id = ?', params: [id] },
    ])
  }

  async listDocumentComments(): Promise<DocumentComment[]> {
    const rows = await this.db.select('SELECT id, document_id, data FROM document_comment')
    return rows.map(r => {
      const rest = JSON.parse(String(r.data)) as Omit<DocumentComment, 'id' | 'documentId'>
      return { id: String(r.id), documentId: String(r.document_id), ...rest }
    })
  }

  async saveDocumentComments(comments: DocumentComment[]) {
    await this.db.batch(comments.map(saveDocumentComment))
  }

  /** At once, so the places and the text they point into never part. */
  async saveDocumentRevision(document: DocumentEntry, comments: DocumentComment[]) {
    await this.db.batch([saveDocument(document), ...comments.map(saveDocumentComment)])
  }

  async deleteDocumentComment(documentId: string, id: string) {
    await this.db.batch([
      { sql: 'DELETE FROM document_comment WHERE document_id = ? AND id = ?', params: [documentId, id] },
    ])
  }

  /** Each document's newest. */
  async listLastDocumentRounds(): Promise<DocumentRound[]> {
    const rows = await this.db.select(
      `SELECT document_id, round, data FROM document_round AS r
       WHERE round = (SELECT MAX(round) FROM document_round WHERE document_id = r.document_id)`,
    )
    return rows.map(r => {
      const rest = JSON.parse(String(r.data)) as Omit<DocumentRound, 'documentId' | 'round'>
      return { documentId: String(r.document_id), round: Number(r.round), ...rest }
    })
  }

  /** At once: the round's text, the document with it as its last round, and the comments now sent. */
  async saveDocumentRound(round: DocumentRound, document: DocumentEntry, sent: DocumentComment[]) {
    const { documentId, round: number, ...rest } = round

    await this.db.batch([
      {
        sql: 'INSERT INTO document_round (document_id, round, data) VALUES (?, ?, ?)',
        params: [documentId, number, JSON.stringify(rest)],
      },
      saveDocument(document),
      ...sent.map(saveDocumentComment),
    ])
  }

  async listReviews(): Promise<Review[]> {
    const rows = await this.db.select('SELECT data FROM agent_review')
    return rows.map(r => JSON.parse(String(r.data)) as Review)
  }

  async saveReview(review: Review) {
    await this.db.batch([
      {
        sql: 'INSERT OR REPLACE INTO agent_review (id, pr_key, data) VALUES (?, ?, ?)',
        params: [review.id, review.prKey, JSON.stringify(review)],
      },
    ])
  }

  async listFindings(): Promise<Finding[]> {
    const rows = await this.db.select('SELECT data FROM agent_finding')
    return rows.map(r => JSON.parse(String(r.data)) as Finding)
  }

  async saveFinding(finding: Finding) {
    await this.db.batch([
      {
        sql: 'INSERT OR REPLACE INTO agent_finding (pr_key, key, data) VALUES (?, ?, ?)',
        params: [finding.prKey, finding.key, JSON.stringify(finding)],
      },
    ])
  }

  /** In the order they were started: by key, as a saved one is written anew, and r10 comes after r9. */
  async listReports(): Promise<Report[]> {
    const rows = await this.db.select('SELECT data FROM agent_report ORDER BY pr_key, length(key), key')
    return rows.map(r => JSON.parse(String(r.data)) as Report)
  }

  async saveReport(report: Report) {
    await this.db.batch([
      {
        sql: 'INSERT OR REPLACE INTO agent_report (pr_key, key, data) VALUES (?, ?, ?)',
        params: [report.prKey, report.key, JSON.stringify(report)],
      },
    ])
  }

  /** In the order they were first reported, as `listReports`. */
  async listItems(): Promise<Item[]> {
    const rows = await this.db.select('SELECT data FROM agent_item ORDER BY pr_key, length(key), key')
    return rows.map(r => JSON.parse(String(r.data)) as Item)
  }

  async saveItem(item: Item) {
    await this.db.batch([
      {
        sql: 'INSERT OR REPLACE INTO agent_item (pr_key, key, report_key, data) VALUES (?, ?, ?, ?)',
        params: [item.prKey, item.key, item.reportKey, JSON.stringify(item)],
      },
    ])
  }

  /** The keys of deleted reports and items. */
  async listUsedKeys(): Promise<{ prKey: string; key: string }[]> {
    const rows = await this.db.select('SELECT pr_key, key FROM agent_used_key')
    return rows.map(r => ({ prKey: String(r.pr_key), key: String(r.key) }))
  }

  /**
   * With its items. Their keys are kept as used, at once, so none is ever given out again. One that a late save
   * brought back is used already.
   */
  async deleteReport(prKey: string, key: string) {
    await this.db.batch([
      {
        sql: `INSERT OR IGNORE INTO agent_used_key (pr_key, key)
              SELECT pr_key, key FROM agent_report WHERE pr_key = ? AND key = ?
              UNION ALL
              SELECT pr_key, key FROM agent_item WHERE pr_key = ? AND report_key = ?`,
        params: [prKey, key, prKey, key],
      },
      { sql: 'DELETE FROM agent_report WHERE pr_key = ? AND key = ?', params: [prKey, key] },
      { sql: 'DELETE FROM agent_item WHERE pr_key = ? AND report_key = ?', params: [prKey, key] },
    ])
  }

  async getSetting<T>(key: string): Promise<T | null> {
    const [row] = await this.db.select('SELECT value FROM setting WHERE key = ?', [key])
    return row ? (JSON.parse(String(row.value)) as T) : null
  }

  async setSetting(key: string, value: unknown) {
    await this.db.batch([
      {
        sql: `INSERT INTO setting (key, value) VALUES (?, ?)
            ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
        params: [key, JSON.stringify(value)],
      },
    ])
  }
}
