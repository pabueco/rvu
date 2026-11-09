import { diffInbox, notificationsFor, type NotificationContent, type NotificationTarget } from '@core/domain/notifications'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { isPermissionGranted, onAction, requestPermission, sendNotification } from '@tauri-apps/plugin-notification'
import { showMainWindow } from '~/platform/tauri'
import { openRun } from './useActionRuns'
import { services, whenReady } from './useWorkspace'

const BASELINE_SETTING = 'notifyBaseline'
const DEBOUNCE_MS = 500

let notified: Record<string, string> = {}
let baselined = new Set<string>()
let permitted = false
let nextId = 1
let lastTarget: NotificationTarget = { kind: 'inbox' }
const targets = new Map<number, NotificationTarget>()

/** Sends one notification, remembering what clicking it opens. */
export function notify(content: NotificationContent) {
  if (!permitted) return
  const id = nextId++
  targets.set(id, content.target)
  lastTarget = content.target
  sendNotification({ id, title: content.title, body: content.body })
}

let initialized = false

async function setup() {
  const { threads, syncStates, repos, folderCounts, openFromOutside } = useWorkspace()
  const { store } = services()

  notified = await store.loadNotified()
  baselined = new Set(await store.getSetting<string[]>(BASELINE_SETTING) ?? [])

  // Not awaited: macOS may wait on a person answering, and sync shouldn't.
  void (async () => {
    permitted = await isPermissionGranted()
    if (!permitted) permitted = await requestPermission() === 'granted'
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

    for (const content of notificationsFor(fresh)) notify(content)
  }

  let timer: ReturnType<typeof setTimeout> | null = null
  const scheduleCheck = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => void check(), DEBOUNCE_MS)
  }
  watch(threads, scheduleCheck)
  watch(syncStates, scheduleCheck, { deep: true })

  watch(() => folderCounts.value.inbox, (count) => {
    void getCurrentWindow().setBadgeCount(count > 0 ? count : undefined)
  }, { immediate: true })
}

export function useNotifications() {
  if (initialized) return
  initialized = true
  whenReady(setup)
}
