import { canToggleResolved } from '@core/domain/types'
import { openExternal } from '~/platform/tauri'

/** The single-key shortcuts. They're off while typing, and `Esc` leaves the editor. */
export function useKeyboardShortcuts() {
  const { selectedThread, setResolved, markDone, clearOverride } = useWorkspace()
  const navigation = useThreadNavigation()
  const toast = useToast()

  const modalOpen = () => Boolean(document.querySelector('[role="dialog"]'))

  /** Runs an action on the open thread, reporting failures instead of hiding them. */
  async function attempt(action: () => Promise<void>) {
    try {
      await action()
    }
    catch (e) {
      toast.add({ title: e instanceof Error ? e.message : String(e), color: 'error' })
    }
  }

  const when = (handler: () => void) => () => {
    if (!modalOpen()) handler()
  }

  defineShortcuts({
    j: when(() => navigation.step(1)),
    k: when(() => navigation.step(-1)),
    n: when(() => navigation.nextNeedingYou()),
    r: when(() => {
      if (selectedThread.value) navigation.requestReplyFocus()
    }),
    o: when(() => {
      if (selectedThread.value) void openExternal(selectedThread.value.thread.url)
    }),
    d: when(() => {
      const view = selectedThread.value
      if (view) void attempt(() => view.overridden ? clearOverride(view) : markDone(view))
    }),
    e: when(() => {
      const view = selectedThread.value
      if (!view) return
      if (canToggleResolved(view.thread)) {
        void attempt(() => setResolved(view, !view.thread.isResolved))
        return
      }
      // The main conversation and review summaries have no resolved state on GitHub.
      toast.add({
        title: 'This thread can’t be resolved on GitHub.',
        actions: [{ label: 'Mark done', onClick: () => void attempt(() => markDone(view)) }],
      })
    }),
  })
}
