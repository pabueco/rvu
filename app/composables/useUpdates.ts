import { isRunning } from '@core/actions/run'
import { listen } from '@tauri-apps/api/event'
import { appRestart } from '~/platform/runs'
import { checkForUpdate, type Update } from '~/platform/tauri'

/** The app stays open in the menu bar for days, so it looks again now and then. */
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000
const OFFER_TOAST = 'update-offer'
/** Its own toast, because the offer's closes itself once Install is clicked. */
const INSTALL_TOAST = 'update-install'

/** The update in the toast, which holds a resource in Rust until it's installed or closed. */
let offered: Update | null = null
/** A version the person said Later to. Only asking again offers it, until the next launch. */
let declined: string | null = null
let installing = false

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/**
 * Offers new versions in a toast, to install now or later. Looks at startup and every
 * few hours, except in dev, and when **Check for Updates…** in the app menu asks.
 */
export function useUpdates() {
  const toast = useToast()
  const { runs } = useActionRuns()
  const { stopRunsRequest } = useAppDialogs()

  function replaceOffered(update: Update | null) {
    if (offered && offered !== update) void offered.close()
    offered = update
  }

  async function checkForUpdates({ manual = false } = {}) {
    let update: Update | null
    try {
      update = await checkForUpdate()
    } catch (e) {
      // Offline or GitHub being slow isn't worth interrupting for, unless asked.
      if (!manual) {
        console.warn('Checking for updates failed', e)
        return
      }
      toast.add({ title: 'Couldn’t check for updates', description: message(e), color: 'error' })
      return
    }
    // Install may have been clicked on an earlier offer while this check was out.
    if (installing || (update && !manual && update.version === declined)) {
      void update?.close()
      return
    }
    if (!update) {
      if (manual) toast.add({ title: 'CodeComms is up to date', icon: 'i-lucide-circle-check', duration: 2000 })
      return
    }
    if (offered?.version === update.version) {
      void update.close()
      // Back again in case it was swiped away, but not over the dialog asking about it.
      if (manual || stopRunsRequest.value?.reason !== 'update') offer(offered)
      return
    }
    replaceOffered(update)
    offer(update)
  }

  function offer(update: Update) {
    toast.add({
      id: OFFER_TOAST,
      title: `CodeComms ${update.version} is available`,
      icon: 'i-lucide-download',
      duration: 0,
      close: false,
      actions: [
        {
          label: 'Later',
          color: 'neutral',
          variant: 'outline',
          onClick: () => {
            declined = update.version
            replaceOffered(null)
          },
        },
        { label: 'Install', onClick: confirmInstall },
      ],
    })
  }

  /**
   * Restarting stops the runs that are going, so with any it asks first, as quitting does.
   * The answer goes to whatever is offered by then, as a newer version may have come in.
   */
  function confirmInstall() {
    const running = runs.value.filter(isRunning).length
    if (!running) {
      if (offered) void install(offered)
      return
    }
    stopRunsRequest.value = {
      running,
      reason: 'update',
      proceed: async () => {
        if (offered) await install(offered)
      },
      // Install closed the toast, so cancelling puts it back for when the runs are done.
      onCancel: () => {
        if (offered) offer(offered)
      },
    }
  }

  /** Every change passes `duration`, because an update without one brings back the default timeout. */
  function showProgress(title: string) {
    toast.update(INSTALL_TOAST, { title, duration: 0 })
  }

  async function install(update: Update) {
    if (installing) return
    installing = true
    // A check that came back while the dialog asked may have shown the offer again.
    toast.remove(OFFER_TOAST)
    const title = `Downloading CodeComms ${update.version}…`
    toast.add({
      id: INSTALL_TOAST,
      title,
      icon: 'i-lucide-loader-circle',
      ui: { icon: 'animate-spin' },
      duration: 0,
      close: false,
    })
    let total = 0
    let received = 0
    let shownPercent = -1
    try {
      await update.downloadAndInstall(event => {
        if (event.event === 'Started') total = event.data.contentLength ?? 0
        if (event.event !== 'Progress' || !total) return
        received += event.data.chunkLength
        const percent = Math.floor((received / total) * 100)
        if (percent === shownPercent) return
        shownPercent = percent
        showProgress(`${title} ${percent}%`)
      })
      showProgress('Restarting CodeComms…')
      await appRestart()
    } catch (e) {
      installing = false
      replaceOffered(null)
      toast.remove(INSTALL_TOAST)
      toast.add({ title: 'Couldn’t install the update', description: message(e), color: 'error' })
    }
  }

  let timer: ReturnType<typeof setInterval> | undefined
  let stopListening: (() => void) | undefined
  onMounted(async () => {
    stopListening = await listen('menu-check-updates', () => void checkForUpdates({ manual: true }))
    if (import.meta.dev) return
    void checkForUpdates()
    timer = setInterval(() => void checkForUpdates(), CHECK_EVERY_MS)
  })
  onUnmounted(() => {
    clearInterval(timer)
    stopListening?.()
  })
}
