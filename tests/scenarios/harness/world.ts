import { DatabaseSync } from 'node:sqlite'
import type { Db, Row, SqlValue } from '@adapters/store/db'
import { migrate } from '@adapters/store/migrations'
import { SqliteStore } from '@adapters/store/sqliteStore'
import type { ActionRun } from '@core/actions/run'
import type { Finding } from '@core/agents/findings'
import type { Item, Report } from '@core/agents/reports'
import type { EditorLaunch } from '@core/domain/editor'
import { NO_COMMENTS, type DocumentEntry } from '@core/documents/documents'
import type { Draft } from '@core/drafts/drafts'
import type { SeenHeads } from '@core/domain/startingPoint'
import type { PullSnapshot } from '@core/domain/types'
import { FakeAgents } from './fakeAgents'
import { FakeGit } from './fakeGit'
import { FakeGitHub } from './fakeGitHub'
import { FakeLlm } from './fakeLlm'
import { FakeRuns } from './fakeRuns'
import { FakeUpdater } from './fakeUpdater'

export interface ToastAction {
  label: string
  onClick: () => void
}

/** A toast as it's on screen now: changing or removing one changes this, and adding one adds it. */
export interface ToastRecord {
  id?: string
  title: string
  description?: string
  color?: string
  actions?: ToastAction[]
  duration?: number
}

/** Everything outside the app's own code: what the fakes answer, and what the app did to them. */
export interface World {
  db: Db & { sqlite: DatabaseSync }
  github: FakeGitHub
  git: FakeGit
  runs: FakeRuns
  agents: FakeAgents
  llm: FakeLlm
  updater: FakeUpdater
  toasts: ToastRecord[]
  /** What was opened outside the app: links, Finder and the editor. */
  opened: string[]
  /** How the editor was started each time, which says the file and line it went to. */
  editorLaunches: EditorLaunch[]
  /** What the native folder picker returns, or null when it is cancelled. */
  chosenFolder: string | null
  documents: {
    /** The markdown files on disk, by path. */
    files: Record<string, string>
    /** When each was last written, by path. One without it was there long before. */
    editedAt: Record<string, number>
    /** Files opened with rvu from Finder that the app hasn't taken yet. */
    opened: string[]
    /** What the native file picker returns, or null when it is cancelled. */
    chosen: string | null
    /** The images of comments in rvu's data folder, by path. */
    commentImages: string[]
  }
  /** What was copied to the clipboard. */
  copied: string[]
  /** Set to make copying fail with it, as a clipboard the app can't write to does. */
  copyError: Error | null
  notifications: { id?: number; title: string; body?: string }[]
  /** What the app registered to hear about clicks on notifications, once it has. */
  notificationClicked: ((id: number | undefined) => void) | null
  /** What the app listens for from the shell, such as the app menu's items, by event name. */
  eventHandlers: Map<string, (payload: unknown) => void>
  /** An earlier start added Review and Explain, so a scenario has only the actions it defines. Unset to have them come. */
  defaultActionsAdded: boolean
}

/** In memory, the way `adapters/store/sqliteStore.test.ts` runs the real store. */
function nodeDb(): Db & { sqlite: DatabaseSync } {
  const sqlite = new DatabaseSync(':memory:')
  return {
    sqlite,
    async select(sql: string, params: SqlValue[] = []) {
      return sqlite.prepare(sql).all(...params) as unknown as Row[]
    },
    async batch(statements) {
      sqlite.exec('BEGIN')
      try {
        for (const statement of statements) sqlite.prepare(statement.sql).run(...(statement.params ?? []))
        sqlite.exec('COMMIT')
      } catch (error) {
        sqlite.exec('ROLLBACK')
        throw error
      }
    },
  }
}

export function createWorld(): World {
  return {
    db: nodeDb(),
    github: new FakeGitHub(),
    git: new FakeGit(),
    runs: new FakeRuns(),
    agents: new FakeAgents(),
    llm: new FakeLlm(),
    updater: new FakeUpdater(),
    toasts: [],
    opened: [],
    chosenFolder: null,
    documents: { files: {}, editedAt: {}, opened: [], chosen: null, commentImages: [] },
    copied: [],
    copyError: null,
    editorLaunches: [],
    notifications: [],
    notificationClicked: null,
    eventHandlers: new Map(),
    defaultActionsAdded: true,
  }
}

// Not a module variable: the setup file and the test file each load their own copy of
// this module, and both have to see the same world.
const slot = globalThis as { scenarioWorld?: World | null }

/** The world the booted app talks to. The fakes look it up on every call, so a restart keeps it. */
export function currentWorld(): World {
  if (!slot.scenarioWorld) throw new Error('No world is set. Boot the app first.')
  return slot.scenarioWorld
}

export function setWorld(world: World | null) {
  slot.scenarioWorld = world
}

/** A repo the person added before this scenario starts. */
export async function addRepoToDb(world: World, repo: string) {
  await migrate(world.db)
  await new SqliteStore(world.db).addRepo(repo)
}

/** A PR the app already had stored before this scenario starts. */
export async function addSnapshotToDb(world: World, snapshot: PullSnapshot) {
  await migrate(world.db)
  await new SqliteStore(world.db).putSnapshots([snapshot])
}

/** A draft the app already had stored before this scenario starts, such as one cut off mid-send. */
export async function addDraftToDb(world: World, draft: Draft) {
  await migrate(world.db)
  await new SqliteStore(world.db).saveDraft(draft)
}

/** Runs the app already had stored before this scenario starts, such as a long history. */
export async function addRunsToDb(world: World, runs: ActionRun[]) {
  await migrate(world.db)
  await new SqliteStore(world.db).saveRuns(runs)
}

/** A report and its item, which the app already had stored before this scenario starts. */
export async function addReportToDb(world: World, report: Report, item: Item) {
  await migrate(world.db)
  const store = new SqliteStore(world.db)
  await store.saveReport(report)
  await store.saveItem(item)
}

/** A review's finding the app already had stored before this scenario starts. */
export async function addFindingToDb(world: World, finding: Finding) {
  await migrate(world.db)
  await new SqliteStore(world.db).saveFinding(finding)
}

/** A file marked seen on this machine before this scenario starts, by the content it had. */
export async function addFileSeenToDb(world: World, prKey: string, path: string, contentKey: string) {
  await migrate(world.db)
  await new SqliteStore(world.db).setFileSeen(prKey, path, contentKey)
}

/** A setting the app saved before this scenario starts, such as the last view an older version left. */
export async function addSettingToDb(world: World, key: string, value: unknown) {
  await migrate(world.db)
  await new SqliteStore(world.db).setSetting(key, value)
}

/** The heads a PR was seen at before this scenario starts. */
export async function addSeenHeadsToDb(world: World, prKey: string, heads: SeenHeads) {
  await migrate(world.db)
  await new SqliteStore(world.db).setSeenHeads(prKey, heads)
}

/** A document the person opened before this scenario starts, without comments. */
export async function addDocumentToDb(world: World, document: Omit<DocumentEntry, keyof typeof NO_COMMENTS>) {
  await migrate(world.db)
  await new SqliteStore(world.db).saveDocument({ ...document, ...NO_COMMENTS })
}

/** Writes a markdown file now, as an agent revising it does. */
export function reviseDocument(world: World, path: string, text: string) {
  world.documents.files[path] = text
  world.documents.editedAt[path] = Date.now()
}

/** What's saved about the documents and their comments, as a restart would find it. */
export async function savedDocuments(world: World) {
  const store = new SqliteStore(world.db)
  const rounds = await world.db.select('SELECT round, data FROM document_round ORDER BY document_id, round')

  return {
    documents: await store.listDocuments(),
    comments: await store.listDocumentComments(),
    rounds: rounds.map(row => ({ round: row.round, ...(JSON.parse(String(row.data)) as { text: string }) })),
  }
}
