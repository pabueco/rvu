import { isRunning } from '@core/actions/run'
import { appRestart, checkForUpdate, type Update } from '~/platform/tauri'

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
 * few hours, except in dev, and whenever `checkForUpdates` is called with `manual`.
 */
export function useUpdates() {
  const toast = useToast()
  const { runs } = useActionRuns()

  function replaceOffered(update: Update | null) {
    if (offered && offered !== update) void offered.close()
    offered = update
  }

  async function checkForUpdates({ manual = false } = {}) {
    if (installing) return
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
    if (!update) {
      if (manual) toast.add({ title: 'CodeComms is up to date', icon: 'i-lucide-circle-check', duration: 2000 })
      return
    }
    if (!manual && update.version === declined) {
      void update.close()
      return
    }
    replaceOffered(update)
    offer(update)
  }

  function offer(update: Update) {
    const running = runs.value.filter(isRunning).length
    toast.add({
      id: OFFER_TOAST,
      title: `CodeComms ${update.version} is available`,
      description: running
        ? `Installing restarts the app, which stops ${running === 1 ? 'the running action' : `${running} running actions`}.`
        : update.body?.split('\n')[0],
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
        { label: 'Install', onClick: () => void install(update) },
      ],
    })
  }

  async function install(update: Update) {
    installing = true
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
        toast.update(INSTALL_TOAST, { title: `${title} ${percent}%` })
      })
      toast.update(INSTALL_TOAST, { title: 'Restarting CodeComms…' })
      await appRestart()
    } catch (e) {
      installing = false
      replaceOffered(null)
      toast.remove(INSTALL_TOAST)
      toast.add({ title: 'Couldn’t install the update', description: message(e), color: 'error' })
    }
  }

  let timer: ReturnType<typeof setInterval> | undefined
  onMounted(() => {
    if (import.meta.dev) return
    void checkForUpdates()
    timer = setInterval(() => void checkForUpdates(), CHECK_EVERY_MS)
  })
  onUnmounted(() => clearInterval(timer))

  return { checkForUpdates }
}
