import { vscodeLink } from '@core/domain/editorLink'
import { checkoutCommand, firstCommentId, prWebUrl, threadWebUrl } from '@core/domain/prLinks'
import { copyText, openExternal } from '~/platform/tauri'

/** Opening and copying things about the current PR, for its header, menus and shortcuts. */
export function usePrActions() {
  const { currentPr, selectedThread, snapshots, checkouts, usesGraphite } = useWorkspace()
  const toast = useToast()

  const graphite = computed(() => currentPr.value ? usesGraphite(currentPr.value.repo) : false)
  const hostName = computed(() => graphite.value ? 'Graphite' : 'GitHub')
  const prUrl = computed(() => currentPr.value ? prWebUrl(currentPr.value, graphite.value) : null)
  const checkout = computed(() => currentPr.value ? checkoutCommand(currentPr.value, graphite.value) : null)

  const threadUrl = computed(() => {
    const view = selectedThread.value
    if (!view) return null
    const snapshot = snapshots.value.get(view.pr.key)
    return threadWebUrl({
      thread: view.thread,
      pr: view.pr,
      commentId: snapshot && firstCommentId(snapshot, view.thread.key),
      graphite: graphite.value,
    })
  })

  const editorUrl = computed(() => {
    const view = selectedThread.value
    const path = checkouts.value[view?.pr.repo ?? '']
    if (!view?.thread.path || !path) return null
    return vscodeLink(path, view.thread.path, view.thread.lineRange?.end)
  })

  async function copy(text: string | null | undefined, what: string) {
    if (!text) return
    try {
      await copyText(text)
      toast.add({ title: `Copied ${what}`, description: text, icon: 'i-lucide-clipboard-check', duration: 2000 })
    }
    catch (e) {
      toast.add({ title: e instanceof Error ? e.message : String(e), color: 'error' })
    }
  }

  const open = (url: string | null | undefined) => {
    if (url) void openExternal(url)
  }

  return {
    graphite,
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
