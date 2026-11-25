// What `setup.ts` puts in place of the modules the app reaches the outside world through.
// Each looks up the current world when it's called, never before, so a restart's fresh
// module graph talks to the same world.
import type { EventCallback } from '@tauri-apps/api/event'
import { currentWorld, type ToastAction, type ToastRecord } from './world'

const notFaked = (name: string) => () => Promise.reject(new Error(`${name} is not faked`))

export const tauri = {
  insideTauri: () => false,
  insideMenuBarPanel: () => false,
  showMainWindow: async () => {},
  setWebviewZoom: async () => {},
  setAppTheme: async () => {},
  menuBarConfigure: async () => {},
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
  editorOpen: async (launch, folder) => {
    currentWorld().opened.push(folder)
    currentWorld().editorLaunches.push(launch)
  },
  copyText: async (text: string) => {
    currentWorld().copied.push(text)
  },
  gtState: async () => null,
  gitBranchSummary: async () => null,
  gitLocalPr: async (checkout, branch, _base, remoteHead) => currentWorld().git.localPr(checkout, branch, remoteHead),
  gitDiff: async (checkout, from, to) => currentWorld().git.diff(checkout, from, to),
  gitShowFile: async (checkout, commit, path) => currentWorld().git.showFile(checkout, commit, path),
  gitWorktrees: async checkout => currentWorld().git.worktrees(checkout),
  gitWorktreeStatus: async folder => currentWorld().git.worktreeStatus(folder),
  gitFetchCommit: async () => {},
  tauriApfel: {
    modelInfo: async () => currentWorld().llm.modelInfo(),
    generate: async request => currentWorld().llm.generate(request),
  },
} satisfies typeof import('~/platform/tauri')

export const runs = {
  runStart: async spec => currentWorld().runs.start(spec),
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
  appQuit: async () => {},
  appRestart: async () => {
    currentWorld().updater.restarts++
  },
  onQuitRequested: async () => () => {},
} satisfies typeof import('~/platform/runs')

// xterm needs a canvas. Runs never get a terminal in a scenario.
export const terminals = {
  lastTerminalSize: () => ({ cols: 100, rows: 30 }),
  disposeTerminal: () => {},
} satisfies Pick<typeof import('~/components/actions/terminals'), 'lastTerminalSize' | 'disposeTerminal'>

export const tauriEvent = {
  listen: async (name, handler) => {
    const { eventHandlers } = currentWorld()
    const registered = handler as EventCallback<unknown>
    eventHandlers.set(name, registered)
    // Only its own registration, as a newer one may have replaced it by then.
    return () => {
      if (eventHandlers.get(name) === registered) eventHandlers.delete(name)
    }
  },
  emitTo: async () => {},
} satisfies Pick<typeof import('@tauri-apps/api/event'), 'listen' | 'emitTo'>

export const tauriWindow = {
  getCurrentWindow: () => ({ setBadgeCount: async () => {} }),
} satisfies { getCurrentWindow(): Pick<import('@tauri-apps/api/window').Window, 'setBadgeCount'> }

export const notification = {
  isPermissionGranted: async () => true,
  requestPermission: async () => 'granted' as const,
  sendNotification: options => {
    const { id, title, body } =
      typeof options === 'string' ? { id: undefined, title: options, body: undefined } : options
    currentWorld().notifications.push({ id, title, body })
  },
  onAction: async handler => {
    currentWorld().notificationClicked = handler
    return {
      plugin: 'notification',
      event: 'actionPerformed',
      channelId: 0,
      unregister: async () => {},
    }
  },
} satisfies Pick<
  typeof import('@tauri-apps/plugin-notification'),
  'isPermissionGranted' | 'requestPermission' | 'sendNotification' | 'onAction'
>

/** `new GitHubAdapter(transport)` hands out the world's host. */
export class FakeGitHubAdapter {
  constructor() {
    return currentWorld().github
  }
}

/** Nuxt UI's `useToast`, as far as the composables use it. */
export const useToast = () => ({
  add: (toast: { id?: string; title?: string; description?: string; color?: string; actions?: ToastAction[] }) => {
    const { toasts } = currentWorld()
    // A toast with the id of one that's shown takes its place.
    if (toast.id) removeToast(toasts, toast.id)
    toasts.push({
      id: toast.id,
      title: toast.title ?? '',
      description: toast.description,
      color: toast.color,
      actions: toast.actions,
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
