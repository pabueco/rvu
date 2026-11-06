import { vscodeLink } from '@core/domain/editorLink'
import { checkoutCommand, prWebUrl, PROVIDER_LABELS, type Provider } from '@core/domain/prLinks'
import { prStateChanges, type ChangeablePrState } from '@core/domain/prStatus'
import { isAuthor } from '@core/domain/roles'
import { openExternal } from '~/platform/tauri'
import { services } from './useWorkspace'

/** Opening and copying things about the current PR, for its header, menus and shortcuts. */
export function usePrActions() {
  const { currentPr, selectedThread, selection, checkouts, providerOf, openInPrView, threadUrlFor, viewer } = useWorkspace()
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
    openInEditor: () => open(editorUrl.value),
    copyBranch: () => copy(currentPr.value?.headRef, 'branch name'),
    copyCheckout: () => copy(checkout.value, 'checkout command'),
    copyPrLink: () => copy(prUrl.value, 'link to PR'),
    copyGitHubLink: () => copy(currentPr.value?.url, 'link to GitHub'),
    copyTitle: () => copy(currentPr.value?.title, 'title'),
  }
}
