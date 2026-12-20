import {
  diffInbox,
  notificationsFor,
  wantedThreads,
  type NotificationContent,
  type NotificationTarget,
} from '@core/domain/notifications'
import {
  notificationsPermitted,
  onNotificationClick,
  setBadgeCount,
  showMainWindow,
  showNotification,
} from '~/platform/tauri'
import { NOTIFY_DEBOUNCE_MS } from '~/lib/time'
import { notificationsPreference } from './preferences/settings'
import { openOnAgentTab } from './agentSelection'
import { openRun } from './useRunPanel'
import { usePreferences } from './usePreferences'
import { useWorkspace } from './useWorkspace'
import { services, whenReady } from './workspace/services'

const BASELINE_SETTING = 'notifyBaseline'

let notified: Record<string, string> = {}
let baselined = new Set<string>()
let permitted = false
/** What to notify about, from Settings. Loaded in `setup`. */
const { notificationSettings } = usePreferences()
let nextId = 1
let lastTarget: NotificationTarget = { kind: 'inbox' }
const targets = new Map<number, NotificationTarget>()

/** Sends one notification, remembering what clicking it opens. */
export function notify(content: NotificationContent) {
  if (!permitted) return
  const id = nextId++
  targets.set(id, content.target)
  lastTarget = content.target
  showNotification({ id, title: content.title, body: content.body })
}

function sendTest() {
  notify({ title: 'rvu', body: 'Notifications are working.', target: { kind: 'inbox' } })
}

let initialized = false

function init() {
  if (initialized) return
  initialized = true
  whenReady(setup)
}

/** A repo counts once it has fully synced, and what it has then is recorded unannounced, so its old news stays quiet. */
async function baselineSyncedRepos() {
  const { threads, syncStates, repos } = useWorkspace()
  const { store } = services()
  for (const repo of repos.value) {
    const state = syncStates.value[repo]
    if (!state?.lastSyncedAt || state.pending !== 0 || baselined.has(repo)) continue

    const { record } = diffInbox(
      threads.value.filter(t => t.pr.repo === repo),
      notified,
      new Set(),
    )
    notified = { ...notified, ...record }
    await store.recordNotified(record)
    baselined = new Set([...baselined, repo])
    await store.setSetting(BASELINE_SETTING, [...baselined])
  }
}

/** Notifies about what's new in the repos that have their baseline. */
async function notifyFresh() {
  const { threads } = useWorkspace()
  const ready = threads.value.filter(t => baselined.has(t.pr.repo))
  const { fresh, record } = diffInbox(ready, notified, baselined)
  if (!Object.keys(record).length) return
  notified = { ...notified, ...record }
  await services().store.recordNotified(record)

  // Recorded even when their kind is off, so turning it back on doesn't bring up old news.
  for (const content of notificationsFor(wantedThreads(fresh, notificationSettings.value))) notify(content)
}

async function check() {
  await baselineSyncedRepos()
  await notifyFresh()
}

/** Opens what a notification, or the inspection strip's Open, points at. */
export function openTarget(target: NotificationTarget) {
  if (target.kind === 'run') void openRun(target.runId)
  else if (target.kind === 'agent') openOnAgentTab(target.prKey, target.entry)
  else void useWorkspace().openFromOutside(target.kind === 'thread' ? target.threadKey : null)
}

function openClicked(id: number | undefined) {
  const target = (id !== undefined && targets.get(id)) || lastTarget
  void showMainWindow()
  openTarget(target)
}

async function setup() {
  const { threads, syncStates, folderCounts } = useWorkspace()
  const { store } = services()

  notified = await store.loadNotified()
  baselined = new Set((await store.getSetting<string[]>(BASELINE_SETTING)) ?? [])
  await notificationsPreference.load()

  // Not awaited: macOS may wait on a person answering, and sync shouldn't.
  void (async () => {
    permitted = await notificationsPermitted()
  })()

  // Has to exist before the first notification, or its clicks aren't reported.
  await onNotificationClick(openClicked)

  let timer: ReturnType<typeof setTimeout> | null = null
  const scheduleCheck = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => void check(), NOTIFY_DEBOUNCE_MS)
  }
  watch(threads, scheduleCheck)
  watch(syncStates, scheduleCheck, { deep: true })

  watch(
    () => (notificationSettings.value.dockBadge ? folderCounts.value.inbox : 0),
    count => {
      void setBadgeCount(count > 0 ? count : undefined)
    },
    { immediate: true },
  )
}

/** Call once from the app to start notifying. Settings uses the rest. */
export function useNotifications() {
  init()
  return { sendTest }
}
