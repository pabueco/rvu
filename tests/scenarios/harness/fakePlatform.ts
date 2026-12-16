// What `setup.ts` puts in place of the modules the app reaches the outside world through.
// Each looks up the current world when it's called, never before, so a restart's fresh
// module graph talks to the same world.
import { currentWorld, type ToastAction, type ToastRecord } from './world'

const notFaked = (name: string) => () => Promise.reject(new Error(`${name} is not faked`))

const listenTo: typeof import('~/platform/tauri').listenTo = async (event, handler) => {
  const { eventHandlers } = currentWorld()
  eventHandlers.set(event, handler as (payload: unknown) => void)
  // Only its own registration, as a newer one may have replaced it by then.
  return () => {
    if (eventHandlers.get(event) === handler) eventHandlers.delete(event)
  }
}

/** Has a space, as the real one does. */
const commentImagesOf = (documentId: string) => `/Users/you/Library/Application Support/rvu/documents/${documentId}/`

export const tauri = {
  insideTauri: () => false,
  insideMenuBarPanel: () => false,
  showMainWindow: async () => {},
  setWebviewZoom: async () => {},
  setAppTheme: async () => {},
  menuBarConfigure: async () => {},
  listenTo,
  emitToWindow: async () => {},
  hideCurrentWindow: async () => {},
  notificationsPermitted: async () => true,
  showNotification: options => {
    currentWorld().notifications.push(options)
  },
  onNotificationClick: async handler => {
    currentWorld().notificationClicked = handler
    return () => {}
  },
  setBadgeCount: async () => {},
  appQuit: async () => {},
  appRestart: async () => {
    currentWorld().updater.restarts++
  },
  onQuitRequested: async () => () => {},
  checkForUpdate: async () => currentWorld().updater.check(),
  openAtLogin: { get: async () => false, set: async () => {} },
  ghStatus: async () => ({ installed: true, version: '2.0.0', path: '/usr/bin/gh', loggedIn: true, message: null }),
  // The GitHub adapter is faked whole, so nothing sends requests through this.
  tauriTransport: { request: notFaked('tauriTransport.request'), upload: notFaked('tauriTransport.upload') },
  tauriDb: {
    select: (sql, params) => currentWorld().db.select(sql, params),
    batch: statements => currentWorld().db.batch(statements),
  },
  openNotificationSettings: async () => {},
  openExternal: async (url: string) => {
    currentWorld().opened.push(url)
  },
  revealInFinder: async (path: string) => {
    currentWorld().opened.push(path)
  },
  EDITOR_NOT_FOUND: 'not_found',
  EMPTY_BLOB: 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391',
  editorOpen: async (launch, folder) => {
    currentWorld().opened.push(folder)
    currentWorld().editorLaunches.push(launch)
  },
  chooseFolder: async () => currentWorld().chosenFolder,
  homeFolder: async () => '/Users/you',
  DOCUMENT_NOT_FOUND: 'not_found',
  documentRead: async (path: string) => {
    const { files, editedAt } = currentWorld().documents
    const text = files[path]
    if (text === undefined) throw new Error('not_found')
    return { text, modifiedMs: editedAt[path] ?? 0 }
  },
  documentImage: notFaked('documentImage'),
  saveCommentImage: async (documentId: string, name: string, _bytes: Uint8Array) => {
    const path = commentImagesOf(documentId) + name
    currentWorld().documents.commentImages.push(path)
    return path
  },
  deleteCommentImages: async (documentId, names) => {
    const { documents } = currentWorld()
    const deleted = new Set(names.map(name => commentImagesOf(documentId) + name))
    documents.commentImages = documents.commentImages.filter(path => !deleted.has(path))
  },
  deleteAllCommentImages: async documentId => {
    const { documents } = currentWorld()
    documents.commentImages = documents.commentImages.filter(path => !path.startsWith(commentImagesOf(documentId)))
  },
  documentsTakeOpened: async () => currentWorld().documents.opened.splice(0),
  onDocumentsOpened: handler => listenTo('documents-opened', handler),
  chooseDocument: async () => currentWorld().documents.chosen,
  copyText: async (text: string) => {
    const { copyError } = currentWorld()
    if (copyError) throw copyError
    currentWorld().copied.push(text)
  },
  gtState: async () => null,
  gitBranchSummary: async () => null,
  gitLocalPr: async (checkout, branch, _base, remoteHead) => currentWorld().git.localPr(checkout, branch, remoteHead),
  gitDiff: async (checkout, from, to) => currentWorld().git.diff(checkout, from, to),
  gitShowFile: async (checkout, commit, path) => currentWorld().git.showFile(checkout, commit, path),
  gitWorktrees: async checkout => currentWorld().git.worktrees(checkout),
  gitWorktreeStatus: async folder => currentWorld().git.worktreeStatus(folder),
  gitMissingCommits: async (checkout, commits) => currentWorld().git.missingCommits(checkout, commits),
  gitFetchCommits: async (checkout, _remote, commits) => currentWorld().git.fetchCommits(checkout, commits),
  gitRemotes: async checkout => currentWorld().git.remotes(checkout),
  gitMergeBase: async (checkout, a, b) => currentWorld().git.mergeBase(checkout, a, b),
  gitRevList: async (checkout, base, head) => currentWorld().git.revList(checkout, base, head),
  gitMergeFile: async (checkout, ours, base, theirs) => currentWorld().git.mergeFile(checkout, ours, base, theirs),
  tauriApfel: {
    modelInfo: async () => currentWorld().llm.modelInfo(),
    generate: async request => currentWorld().llm.generate(request),
  },
} satisfies typeof import('~/platform/tauri')

export const runs = {
  runStart: async spec => currentWorld().runs.start(spec),
  runStartPiped: async spec => currentWorld().runs.startPiped(spec),
  runAttach: async () => {},
  runInput: async () => {},
  runResize: async () => {},
  runCancel: async runId => currentWorld().runs.cancel(runId),
  runsList: async () => structuredClone(currentWorld().runs.live),
  runsPrune: async keep => currentWorld().runs.prune(keep),
  onRunEnded: async handler => {
    currentWorld().runs.listen(handler)
    return () => {}
  },
  onRunState: async handler => {
    currentWorld().runs.listenToState(handler)
    return () => {}
  },
} satisfies typeof import('~/platform/runs')

export const agents = {
  agentWorktreePrepare: async (_checkout, repo, number, head, moveToHead) =>
    currentWorld().agents.prepare(repo, number, head, moveToHead),
  agentWorktreeRemove: async (_checkout, repo, number) => currentWorld().agents.remove(repo, number),
  agentWorktreesList: async () => currentWorld().agents.list(),
  agentWorktreesRoot: async () => currentWorld().agents.root,
  agentSnapshot: async folder => currentWorld().agents.snapshot(folder, currentWorld().git.headIn(folder)),
  agentRunStart: async spec => currentWorld().agents.start(spec),
  agentRunCancel: async runId => currentWorld().agents.cancel(runId),
  agentRunOutput: async runId => `The output of ${runId}`,
  agentRunsPrune: async keep => currentWorld().agents.prune(keep),
  agentRunDirWrite: async (runId, files) => currentWorld().agents.writeRunDir(runId, files),
  onAgentRunEnded: async handler => {
    currentWorld().agents.listenForEnds(handler)
    return () => {}
  },
  mcpPort: async () => currentWorld().agents.port,
  mcpOpen: async (token, runId, tools) => currentWorld().agents.openToken(token, runId, tools),
  mcpClose: async runId => currentWorld().agents.close(runId),
  mcpReply: async (callId, reply) => currentWorld().agents.reply(callId, reply),
  onMcpCall: async handler => {
    currentWorld().agents.listenForCalls(handler)
    return () => {}
  },
} satisfies typeof import('~/platform/agents')

// xterm needs a canvas. Runs never get a terminal in a scenario.
export const terminals = {
  lastTerminalSize: () => ({ cols: 100, rows: 30 }),
  disposeTerminal: () => {},
} satisfies Pick<typeof import('~/platform/terminals'), 'lastTerminalSize' | 'disposeTerminal'>

/** `new GitHubAdapter(transport)` hands out the world's host. */
export class FakeGitHubAdapter {
  constructor() {
    return currentWorld().github
  }
}

/** Nuxt UI's `useToast`, as far as the composables use it. */
export const useToast = () => ({
  add: (toast: {
    id?: string
    title?: string
    description?: string
    color?: string
    actions?: ToastAction[]
    duration?: number
  }) => {
    const { toasts } = currentWorld()
    // A toast with the id of one that's shown takes its place.
    if (toast.id) removeToast(toasts, toast.id)
    toasts.push({
      id: toast.id,
      title: toast.title ?? '',
      description: toast.description,
      color: toast.color,
      actions: toast.actions,
      duration: toast.duration,
    })
  },
  update: (id: string, change: { title?: string }) => {
    const shown = currentWorld().toasts.find(toast => toast.id === id)
    if (shown && change.title !== undefined) shown.title = change.title
  },
  remove: (id: string) => removeToast(currentWorld().toasts, id),
})

function removeToast(toasts: ToastRecord[], id: string) {
  const index = toasts.findIndex(toast => toast.id === id)
  if (index !== -1) toasts.splice(index, 1)
}
