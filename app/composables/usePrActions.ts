import { vscodeLink } from '@core/domain/editorLink'
import { checkoutCommand, firstCommentId, prWebUrl, PROVIDER_LABELS, threadWebUrl, type Provider } from '@core/domain/prLinks'
import { openExternal } from '~/platform/tauri'

/** Opening and copying things about the current PR, for its header, menus and shortcuts. */
export function usePrActions() {
  const { currentPr, selectedThread, selection, snapshots, checkouts, providerOf, openInPrView } = useWorkspace()
  const copy = useCopy()

  const provider = computed<Provider>(() => currentPr.value ? providerOf(currentPr.value.repo) : 'github')
  const hostName = computed(() => PROVIDER_LABELS[provider.value])
  const prUrl = computed(() => currentPr.value ? prWebUrl(currentPr.value, provider.value) : null)
  const checkout = computed(() => currentPr.value ? checkoutCommand(currentPr.value, provider.value) : null)

  const threadUrl = computed(() => {
    const view = selectedThread.value
    if (!view) return null
    const snapshot = snapshots.value.get(view.pr.key)
    return threadWebUrl({
      thread: view.thread,
      pr: view.pr,
      commentId: snapshot && firstCommentId(snapshot, view.thread.key),
      provider: provider.value,
    })
  })

  const editorUrl = computed(() => {
    const view = selectedThread.value
    const path = checkouts.value[view?.pr.repo ?? '']
    if (!view?.thread.path || !path) return null
    return vscodeLink(path, view.thread.path, view.thread.lineRange?.end)
  })

  const open = (url: string | null | undefined) => {
    if (url) void openExternal(url)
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
    openChecks: () => open(currentPr.value && `${currentPr.value.url}/checks`),
    openInEditor: () => open(editorUrl.value),
    copyBranch: () => copy(currentPr.value?.headRef, 'branch name'),
    copyCheckout: () => copy(checkout.value, 'checkout command'),
    copyPrLink: () => copy(prUrl.value, 'link to PR'),
    copyGitHubLink: () => copy(currentPr.value?.url, 'link to GitHub'),
    copyTitle: () => copy(currentPr.value?.title, 'title'),
  }
}
