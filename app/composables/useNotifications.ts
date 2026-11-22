import {
  DEFAULT_NOTIFICATION_SETTINGS, diffInbox, notificationsFor, wantedThreads,
  type NotificationContent, type NotificationSettings, type NotificationTarget,
} from '@core/domain/notifications'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { isPermissionGranted, onAction, requestPermission, sendNotification } from '@tauri-apps/plugin-notification'
import { showMainWindow } from '~/platform/tauri'
import { openRun } from './useActionRuns'
import { services, whenReady } from './useWorkspace'

const BASELINE_SETTING = 'notifyBaseline'
const SETTINGS_SETTING = 'notifications'
const DEBOUNCE_MS = 500

let notified: Record<string, string> = {}
let baselined = new Set<string>()
/** Whether macOS lets the app notify. It only asks once, so after that it's changed in System Settings. */
const permitted = ref(false)
/** What to notify about, from Settings. Loaded in `setup`, where newer settings fall back to their defaults. */
export const notificationSettings = shallowRef<NotificationSettings>(DEFAULT_NOTIFICATION_SETTINGS)
let nextId = 1
let lastTarget: NotificationTarget = { kind: 'inbox' }
const targets = new Map<number, NotificationTarget>()

/** Sends one notification, remembering what clicking it opens. */
export function notify(content: NotificationContent) {
  if (!permitted.value) return
  const id = nextId++
  targets.set(id, content.target)
  lastTarget = content.target
  sendNotification({ id, title: content.title, body: content.body })
}

async function setNotificationSettings(changes: Partial<NotificationSettings>) {
  notificationSettings.value = { ...notificationSettings.value, ...changes }
  await services().store.setSetting(SETTINGS_SETTING, notificationSettings.value)
}

async function refreshPermission() {
  permitted.value = await isPermissionGranted()
}

function sendTest() {
  notify({ title: 'CodeComms', body: 'Notifications are working.', target: { kind: 'inbox' } })
}

let initialized = false

async function setup() {
  const { threads, syncStates, repos, folderCounts, openFromOutside } = useWorkspace()
  const { store } = services()

  notified = await store.loadNotified()
  baselined = new Set(await store.getSetting<string[]>(BASELINE_SETTING) ?? [])
  notificationSettings.value = { ...DEFAULT_NOTIFICATION_SETTINGS, ...await store.getSetting<Partial<NotificationSettings>>(SETTINGS_SETTING) }

  // Not awaited: macOS may wait on a person answering, and sync shouldn't.
  void (async () => {
    permitted.value = await isPermissionGranted()
    if (!permitted.value) permitted.value = await requestPermission() === 'granted'
  })()

  // Has to exist before the first notification, or its clicks aren't reported.
  await onAction((event) => {
    const id = event.notification?.id
    const target = (id !== undefined && targets.get(id)) || lastTarget
    void showMainWindow()
    if (target.kind === 'run') void openRun(target.runId)
    else void openFromOutside(target.kind === 'thread' ? target.threadKey : null)
  })

  async function check() {
    // A repo counts once it has fully synced, so its old news stays quiet.
    for (const repo of repos.value) {
      const state = syncStates.value[repo]
      if (state?.lastSyncedAt && state.pending === 0 && !baselined.has(repo)) {
        const { record } = diffInbox(threads.value.filter(t => t.pr.repo === repo), notified, new Set())
        notified = { ...notified, ...record }
        await store.recordNotified(record)
        baselined = new Set([...baselined, repo])
        await store.setSetting(BASELINE_SETTING, [...baselined])
      }
    }

    const ready = threads.value.filter(t => baselined.has(t.pr.repo))
    const { fresh, record } = diffInbox(ready, notified, baselined)
    if (!Object.keys(record).length) return
    notified = { ...notified, ...record }
    await store.recordNotified(record)

    // Recorded even when their kind is off, so turning it back on doesn't bring up old news.
    for (const content of notificationsFor(wantedThreads(fresh, notificationSettings.value))) notify(content)
  }

  let timer: ReturnType<typeof setTimeout> | null = null
  const scheduleCheck = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => void check(), DEBOUNCE_MS)
  }
  watch(threads, scheduleCheck)
  watch(syncStates, scheduleCheck, { deep: true })

  watch(() => notificationSettings.value.dockBadge ? folderCounts.value.inbox : 0, (count) => {
    void getCurrentWindow().setBadgeCount(count > 0 ? count : undefined)
  }, { immediate: true })
}

/** Call once from the app to start notifying. Settings uses the rest. */
export function useNotifications() {
  if (!initialized) {
    initialized = true
    whenReady(setup)
  }
  return { settings: notificationSettings, setNotificationSettings, permitted, refreshPermission, sendTest }
}
