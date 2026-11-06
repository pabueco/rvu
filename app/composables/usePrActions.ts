import { vscodeLink } from '@core/domain/editorLink'
import { checkoutCommand, prWebUrl, PROVIDER_LABELS, type Provider } from '@core/domain/prLinks'
import { prStateChanges, type ChangeablePrState } from '@core/domain/prStatus'
import { isAuthor, isDirectlyRequested } from '@core/domain/roles'
import type { ReviewVerdict } from '@core/domain/types'
import { openExternal } from '~/platform/tauri'
import { services } from './useWorkspace'

/** Opening and copying things about the current PR, for its header, menus and shortcuts. */
export function usePrActions() {
  const { currentPr, selectedThread, selection, checkouts, providerOf, openInPrView, threadUrlFor, viewer, snapshots, threads, openThread } = useWorkspace()
  const copy = useCopy()
  const toast = useToast()

  const provider = computed<Provider>(() => currentPr.value ? providerOf(currentPr.value.repo) : 'github')
  const hostName = computed(() => PROVIDER_LABELS[provider.value])
  const prUrl = computed(() => currentPr.value ? prWebUrl(currentPr.value, provider.value) : null)
  const checkout = computed(() => currentPr.value ? checkoutCommand(currentPr.value, provider.value) : null)

  const threadUrl = computed(() => selectedThread.value ? threadUrlFor(selectedThread.value) : null)

  const editorUrl = computed(() => {
    const view = selectedThread.value
    const path = checkouts.value[view?.pr.repo ?? '']
    if (!view?.thread.path || !path) return null
    return vscodeLink(path, view.thread.path, view.thread.lineRange?.end)
  })

  const open = (url: string | null | undefined) => {
    if (url) void openExternal(url)
  }

  const isMine = computed(() => Boolean(currentPr.value && viewer.value && isAuthor(currentPr.value, viewer.value)))
  /** The host doesn't let anyone review their own PR. */
  const canReview = computed(() => currentPr.value?.status === 'open' && Boolean(viewer.value) && !isMine.value)
  const reviewRequested = computed(() => {
    const snapshot = currentPr.value && snapshots.value.get(currentPr.value.key)
    return Boolean(snapshot && viewer.value && isDirectlyRequested(snapshot, viewer.value))
  })

  /**
   * Opens the main thread, among the rest of the PR, with its reply box set to write a
   * review. Without a verdict, one already picked stays, otherwise it's a comment.
   * Nothing is sent: that's still up to the person.
   */
  async function startReview(verdict?: ReviewVerdict) {
    const pr = currentPr.value
    const main = pr && threads.value.find(t => t.pr.key === pr.key && t.thread.kind === 'main')
    if (!main || !canReview.value) return
    const { drafts, setReview } = useDrafts()
    await setReview(main, verdict ?? drafts.value.get(main.thread.key)?.review ?? 'comment')
    if (selection.value.kind === 'folder') await openInPrView(main)
    else await openThread(main)
    // The reply box for that thread only exists after the next render.
    await nextTick()
    useThreadNavigation().requestReplyFocus()
  }

  const checksUrl = () => currentPr.value && `${currentPr.value.url}/checks`

  async function setPrState(target: ChangeablePrState) {
    const pr = currentPr.value
    if (!pr) return
    const { host, engine } = services()
    try {
      for (const change of prStateChanges(pr, target)) await host.changePrState(pr.nodeId, change)
    }
    catch (e) {
      toast.add({ title: e instanceof Error ? e.message : String(e), color: 'error' })
    }
    // Also after a failure, since one of two steps may have gone through.
    await engine.refresh(pr.key).catch(() => null)
  }

  return {
    openPrView: () => {
      if (selection.value.kind === 'folder' && selectedThread.value) void openInPrView(selectedThread.value)
    },
    provider,
    hostName,
    prUrl,
    checkout,
    threadUrl,
    editorUrl,
    openPr: () => open(prUrl.value),
    openThread: () => open(threadUrl.value),
    openOnGitHub: () => open(currentPr.value?.url),
    openChecks: () => open(checksUrl()),
    openCheck: (url: string | null) => open(url ?? checksUrl()),
    setPrState,
    isMine,
    canReview,
    reviewRequested,
    startReview,
    openInEditor: () => open(editorUrl.value),
    copyBranch: () => copy(currentPr.value?.headRef, 'branch name'),
    copyCheckout: () => copy(checkout.value, 'checkout command'),
    copyPrLink: () => copy(prUrl.value, 'link to PR'),
    copyGitHubLink: () => copy(currentPr.value?.url, 'link to GitHub'),
    copyTitle: () => copy(currentPr.value?.title, 'title'),
  }
}
