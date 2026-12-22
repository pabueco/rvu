// What stories get in place of `app/platform/tauri.ts`: there's no Tauri in a browser.
// Each answer is the harmless one, typed against the real export so the two can't drift.
import type { RawWorktreeStatus } from '@adapters/git/worktrees'
import type { FileChange } from '@core/domain/prFiles'
import { commitGraph, gitDiffOutput } from '@core/testing/commitGraph'
import type * as real from '../../app/platform/tauri'

export type { DocumentFile, GhStatus, Update } from '../../app/platform/tauri'

const unavailable = () => Promise.reject(new Error('Not available in Storybook'))
const noUnlisten = async () => () => {}

export const insideTauri: typeof real.insideTauri = () => false
export const insideMenuBarPanel: typeof real.insideMenuBarPanel = () => false
export const showMainWindow: typeof real.showMainWindow = async () => {}
export const setWebviewZoom: typeof real.setWebviewZoom = async () => {}
export const setAppTheme: typeof real.setAppTheme = async () => {}
export const menuBarConfigure: typeof real.menuBarConfigure = async () => {}
export const listenTo: typeof real.listenTo = noUnlisten
export const emitToWindow: typeof real.emitToWindow = async () => {}
export const hideCurrentWindow: typeof real.hideCurrentWindow = async () => {}
export const notificationsPermitted: typeof real.notificationsPermitted = async () => true
export const showNotification: typeof real.showNotification = options => console.info('notification', options)
export const onNotificationClick: typeof real.onNotificationClick = noUnlisten
export const setBadgeCount: typeof real.setBadgeCount = async () => {}
export const appQuit: typeof real.appQuit = async () => {}
export const appRestart: typeof real.appRestart = async () => {}
export const onQuitRequested: typeof real.onQuitRequested = noUnlisten
export const checkForUpdate: typeof real.checkForUpdate = async () => null
export const openAtLogin: typeof real.openAtLogin = { get: async () => false, set: async () => {} }

export const ghStatus: typeof real.ghStatus = async () => ({
  installed: true,
  version: '2.80.0',
  path: '/opt/homebrew/bin/gh',
  loggedIn: true,
  message: null,
})

export const tauriTransport: typeof real.tauriTransport = { request: unavailable, upload: unavailable }
// An empty database that takes every write, so clicks that save (marking read, opening a
// thread) work as in the app. Nothing reads back what was written.
export const tauriDb: typeof real.tauriDb = { select: async () => [], batch: async () => {} }
export const tauriApfel: typeof real.tauriApfel = { modelInfo: unavailable, generate: unavailable }

export const openNotificationSettings: typeof real.openNotificationSettings = async () => {}
export const openExternal: typeof real.openExternal = async url => console.info('open', url)
export const chooseFolder: typeof real.chooseFolder = async () => null
export const revealInFinder: typeof real.revealInFinder = async path => console.info('reveal', path)
export const homeFolder: typeof real.homeFolder = async () => '/Users/you'
export const pathIsFile: typeof real.pathIsFile = async () => false
export const DOCUMENT_NOT_FOUND: typeof real.DOCUMENT_NOT_FOUND = 'not_found'
/** Document texts by path. Filled from a story's seed. Not in the real module. */
export const storyDocuments = new Map<string, string>()
/** When every story document was last edited: a few minutes ago, as they're being worked on. */
const storyDocumentsEdited = Date.now() - 3 * 60_000
export const documentRead: typeof real.documentRead = async path => {
  const text = storyDocuments.get(path)
  if (text === undefined) throw new Error(DOCUMENT_NOT_FOUND)
  return { text, modifiedMs: storyDocumentsEdited }
}
export const documentImage: typeof real.documentImage = unavailable
export const saveCommentImage: typeof real.saveCommentImage = async (documentId, name) =>
  `/stories/documents/${documentId}/${name}`
export const deleteCommentImages: typeof real.deleteCommentImages = async () => {}
export const deleteAllCommentImages: typeof real.deleteAllCommentImages = async () => {}
export const documentsTakeOpened: typeof real.documentsTakeOpened = async () => []
export const documentsOpenDropped: typeof real.documentsOpenDropped = async () => {}
export const onDocumentsOpened: typeof real.onDocumentsOpened = noUnlisten
export const chooseDocument: typeof real.chooseDocument = async () => null
export const EDITOR_NOT_FOUND: typeof real.EDITOR_NOT_FOUND = 'not_found'
export const editorOpen: typeof real.editorOpen = async () => {}
export const copyText: typeof real.copyText = async text => console.info('copy', text)

/** A repo's history as a story seeds it. Its checkouts all have it. */
export interface StoryHistory {
  /** Each commit's parents. */
  parents: Record<string, string[]>
  /** What diffing two commits lists, by `${base}..${head}`: `'pending'` never answers, and `'failing'` is git failing. */
  diffs: Record<string, FileChange[] | 'pending' | 'failing'>
  /** Commits the checkout lacks and no remote serves. */
  gone?: string[]
  /** What `git merge-file` answers, by its sides as `${ours} ${base} ${theirs}`. Without one, git can't say. */
  merges?: Record<string, { text: string; conflicts: number }>
}

/**
 * What `git` answers, in its raw formats: worktrees by checkout and by folder, as the Worktrees page
 * reads git again when it opens, and the history and remotes comparing reads. Filled from a story's
 * seed. Not in the real module.
 */
export const storyGit = {
  worktrees: new Map<string, string>(),
  statuses: new Map<string, RawWorktreeStatus>(),
  /** `git remote -v` by checkout. */
  remotes: new Map<string, string>(),
  history: null as StoryHistory | null,
  /** File text by `${commit}:${path}`. */
  files: new Map<string, string>(),
}

/** The seeded history's graph, without the commits that are gone. Null without a history. */
function storyGraph() {
  const history = storyGit.history
  if (!history) return null

  const gone = new Set(history.gone)
  const graph = commitGraph(history.parents)
  return { has: (commit: string) => graph.has(commit) && !gone.has(commit), graph }
}

export const gtState: typeof real.gtState = async () => null
export const gitBranchSummary: typeof real.gitBranchSummary = async () => null
export const gitLocalPr: typeof real.gitLocalPr = async () => null
export const gitDiff: typeof real.gitDiff = async (_checkout, from, to) => {
  const files = storyGit.history?.diffs[`${from}..${to}`]
  if (files === 'pending') return new Promise(() => {})
  if (files === undefined || files === 'failing') return null
  return gitDiffOutput(files)
}
export const gitShowFiles: typeof real.gitShowFiles = async (_checkout, commit, paths) =>
  paths.map(path => storyGit.files.get(`${commit}:${path}`) ?? null)
export const gitWorktrees: typeof real.gitWorktrees = async checkout => storyGit.worktrees.get(checkout) ?? null
export const gitWorktreeStatus: typeof real.gitWorktreeStatus = async folder => storyGit.statuses.get(folder) ?? null
export const gitMissingCommits: typeof real.gitMissingCommits = async (_checkout, commits) => {
  const story = storyGraph()
  return story && commits.filter(commit => !story.has(commit))
}
// Whatever is missing, no remote serves.
export const gitFetchCommits: typeof real.gitFetchCommits = async (_checkout, _remote, commits) => commits
export const gitRemotes: typeof real.gitRemotes = async checkout => storyGit.remotes.get(checkout) ?? null
export const gitMergeBase: typeof real.gitMergeBase = async (_checkout, a, b) => {
  const story = storyGraph()
  if (!story?.has(a) || !story.has(b)) return null
  return story.graph.mergeBase(a, b)
}
export const gitRevList: typeof real.gitRevList = async (_checkout, base, head) => {
  const story = storyGraph()
  if (!story?.has(base) || !story.has(head)) return null
  return story.graph.commitsSince(base, head)
}
export const gitMergeFile: typeof real.gitMergeFile = async (_checkout, ours, base, theirs) =>
  storyGit.history?.merges?.[`${ours} ${base} ${theirs}`] ?? null
export const EMPTY_BLOB: typeof real.EMPTY_BLOB = 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391'
