import type { Db } from './db'

/**
 * Local-only state can't be refetched, so these only ever move forward.
 * `PRAGMA user_version` records how many have run.
 */
export const MIGRATIONS: string[][] = [
  [
    `CREATE TABLE repo (key TEXT PRIMARY KEY, added_at INTEGER NOT NULL)`,
    `CREATE TABLE setting (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
    `CREATE TABLE pr_snapshot (
      pr_key TEXT PRIMARY KEY,
      repo TEXT NOT NULL,
      number INTEGER NOT NULL,
      updated_at TEXT NOT NULL,
      head_oid TEXT NOT NULL,
      status TEXT NOT NULL,
      doc TEXT NOT NULL
    )`,
    `CREATE INDEX pr_snapshot_repo ON pr_snapshot (repo)`,
    `CREATE TABLE sync_meta (repo TEXT PRIMARY KEY, etag TEXT, last_full_at INTEGER NOT NULL)`,
  ],
  [
    `CREATE TABLE read_marker (thread_key TEXT PRIMARY KEY, read_through TEXT NOT NULL)`,
    `CREATE TABLE state_override (thread_key TEXT PRIMARY KEY, state TEXT NOT NULL, at TEXT NOT NULL)`,
    `CREATE TABLE sent_link (thread_key TEXT PRIMARY KEY, at TEXT NOT NULL)`,
  ],
  [
    `CREATE TABLE draft (
      thread_key TEXT PRIMARY KEY,
      pr_key TEXT NOT NULL,
      body TEXT NOT NULL,
      mode TEXT NOT NULL,
      resolve_on_send INTEGER NOT NULL,
      status TEXT NOT NULL,
      queued_at_head TEXT,
      queued_at_stats TEXT,
      sending_at TEXT,
      posted_at TEXT,
      error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
  ],
  [`CREATE TABLE notified (thread_key TEXT PRIMARY KEY, fingerprint TEXT NOT NULL)`],
  [
    // "Mark done" used to store 'resolved', and it's the only thing that wrote overrides.
    `UPDATE state_override SET state = 'done' WHERE state = 'resolved'`,
  ],
  [`ALTER TABLE draft ADD COLUMN review TEXT`],
  [
    `CREATE TABLE action_run (
      id TEXT PRIMARY KEY,
      action_id TEXT NOT NULL,
      action_name TEXT NOT NULL,
      command TEXT NOT NULL,
      mode TEXT NOT NULL,
      pr_key TEXT NOT NULL,
      pr_title TEXT NOT NULL,
      started_at TEXT NOT NULL,
      end_status TEXT,
      ended_at TEXT,
      exit_code INTEGER,
      error TEXT,
      read_at TEXT,
      dismissed INTEGER NOT NULL DEFAULT 0
    )`,
  ],
  [
    // Seen marks on content that's only local. GitHub keeps them for its own version.
    `CREATE TABLE file_seen (
      pr_key TEXT NOT NULL,
      path TEXT NOT NULL,
      content_key TEXT NOT NULL,
      seen_at INTEGER NOT NULL,
      PRIMARY KEY (pr_key, path)
    )`,
  ],
  // Where a comment that starts a new thread goes, as JSON.
  ['ALTER TABLE draft ADD COLUMN anchor TEXT'],
  // The message an edit draft rewrites, as JSON.
  ['ALTER TABLE draft ADD COLUMN edit TEXT'],
  [
    // The head a PR was last seen at and the one before it, for "Since you looked".
    `CREATE TABLE seen_head (
      pr_key TEXT PRIMARY KEY,
      last_head TEXT NOT NULL,
      last_at TEXT NOT NULL,
      before_head TEXT,
      before_at TEXT
    )`,
  ],
  [`CREATE TABLE agent_conversation (id TEXT PRIMARY KEY, pr_key TEXT NOT NULL, data TEXT NOT NULL)`],
  [
    `CREATE TABLE agent_review (id TEXT PRIMARY KEY, pr_key TEXT NOT NULL, data TEXT NOT NULL)`,
    `CREATE TABLE agent_finding (pr_key TEXT NOT NULL, key TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (pr_key, key))`,
  ],
  [`CREATE TABLE document (id TEXT PRIMARY KEY, path TEXT NOT NULL UNIQUE, data TEXT NOT NULL)`],
  [
    `CREATE TABLE document_round (document_id TEXT NOT NULL, round INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY (document_id, round))`,
    `CREATE TABLE document_comment (document_id TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (document_id, id))`,
  ],
  [
    // What the run was given and where it ran, as JSON. Null on runs from before this was kept.
    'ALTER TABLE action_run ADD COLUMN input TEXT',
    `UPDATE action_run SET mode = 'terminal' WHERE mode = 'interactive'`,
  ],
  [
    `CREATE TABLE agent_report (pr_key TEXT NOT NULL, key TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (pr_key, key))`,
    `CREATE TABLE agent_item (pr_key TEXT NOT NULL, key TEXT NOT NULL, report_key TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (pr_key, key))`,
    // The keys of deleted reports and items, which are never given out again.
    `CREATE TABLE agent_used_key (pr_key TEXT NOT NULL, key TEXT NOT NULL, PRIMARY KEY (pr_key, key))`,
  ],
  [
    // Reports and items took the place of reviews and their findings and parts.
    `DROP TABLE agent_review`,
    `DROP TABLE agent_finding`,
    `DELETE FROM agent_conversation WHERE json_extract(data, '$.subject.kind') IN ('finding', 'part')`,
    `DELETE FROM setting WHERE key IN ('reviewTypes', 'agentSegment')`,
  ],
  [`CREATE TABLE agent_inspection (pr_key TEXT PRIMARY KEY, data TEXT NOT NULL)`],
]

export const CACHE_VERSION = 13

export async function migrate(db: Db) {
  const [row] = await db.select('PRAGMA user_version')
  const current = Number(row?.user_version ?? 0)
  for (let version = current; version < MIGRATIONS.length; version++) {
    await db.batch([...MIGRATIONS[version]!.map(sql => ({ sql })), { sql: `PRAGMA user_version = ${version + 1}` }])
  }

  const [cache] = await db.select(`SELECT value FROM setting WHERE key = 'cache_version'`)
  if (Number(cache?.value ?? 0) !== CACHE_VERSION) {
    await db.batch([
      { sql: 'DELETE FROM pr_snapshot' },
      { sql: 'DELETE FROM sync_meta' },
      {
        sql: `INSERT INTO setting (key, value) VALUES ('cache_version', ?)
              ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
        params: [String(CACHE_VERSION)],
      },
    ])
  }
}
