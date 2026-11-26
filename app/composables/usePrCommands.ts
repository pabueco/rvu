import { reviewerChanges } from '@core/domain/bulkEdit'
import { lineSpan, pathWithLines } from '@core/domain/codeLocation'
import { firstChangedLine } from '@core/domain/prFiles'
import { checkoutCommand, prWebUrl, type Provider } from '@core/domain/prLinks'
import { prStateChanges, type ChangeablePrState } from '@core/domain/prStatus'
import { openReviewRequests } from '@core/domain/reviewers'
import { isAuthor, isDirectlyRequested } from '@core/domain/roles'
import type { PendingReviewComment, ReviewVerdict } from '@core/domain/types'
import { errorText } from '~/errorText'
import { openExternal } from '~/platform/tauri'
import { services } from './useWorkspace'

const handles = (logins: string[]) =>
  new Intl.ListFormat('en', { type: 'conjunction' }).format(logins.map(login => `@${login}`))

/** Says who was asked, and who was no longer asked. */
function reviewersChangedToast(added: string[], removed: string[]) {
  const stopped = removed.length ? `Stopped asking ${handles(removed)}` : undefined
  if (!added.length) return { title: `${stopped} for review` }
  return { title: `Asked ${handles(added)} for review`, description: stopped && `${stopped}.` }
}

/** Opening and copying things about the current PR, for its header, menus and shortcuts. */
export function usePrCommands() {
  const {
    currentPr,
    selectedThread,
    selection,
    checkouts,
    providerOf,
    hostNameOf,
    openInPrView,
    threadUrlFor,
    viewer,
    snapshots,
    threads,
    openThread,
    refreshCurrentPr,
  } = useWorkspace()
  const copy = useCopy()
  const toast = useToast()

  const provider = computed<Provider>(() => (currentPr.value ? providerOf(currentPr.value.repo) : 'github'))
  const hostName = computed(() => (currentPr.value ? hostNameOf(currentPr.value.repo) : 'GitHub'))
  const prUrl = computed(() => (currentPr.value ? prWebUrl(currentPr.value, provider.value) : null))
  const checkout = computed(() => (currentPr.value ? checkoutCommand(currentPr.value, provider.value) : null))

  const threadUrl = computed(() => (selectedThread.value ? threadUrlFor(selectedThread.value) : null))

  const files = usePrFiles()
  const editor = useEditor()
  const worktrees = useWorktrees()

  /** The file in the Files tab, otherwise the open thread's. */
  const editorTarget = computed(() => {
    const file = files.shown.value ? files.selectedFile.value : null
    if (file) return file.status === 'removed' ? null : { path: file.path, line: firstChangedLine(file) }
    const thread = files.shown.value ? null : selectedThread.value?.thread
    return thread?.path ? { path: thread.path, line: thread.lineRange?.end ?? null } : null
  })

  /** The file on screen: the Files tab's, otherwise the open thread's, with the lines it's about. */
  const shownLocation = computed(() => {
    if (files.shown.value) {
      const path = files.selectedFile.value?.path
      return path ? { path, lines: null } : null
    }
    const thread = selectedThread.value?.thread
    return thread?.path ? { path: thread.path, lines: lineSpan(thread.lineRange) } : null
  })

  function copyPath({ withLines }: { withLines: boolean }) {
    const location = shownLocation.value
    if (!location) return
    if (withLines && location.lines) void copy(pathWithLines(location.path, location.lines), 'path and lines')
    else void copy(location.path, 'path')
  }

  const canOpenInEditor = computed(() => Boolean(editorTarget.value && checkouts.value[currentPr.value?.repo ?? '']))

  async function openInEditor() {
    const pr = currentPr.value
    const target = editorTarget.value
    const folder = pr && target ? await worktrees.folderOf(pr) : null
    if (folder && target) await editor.open({ folder, file: target.path, line: target.line })
  }

  /** Where the PR on screen is checked out, as last read. */
  const worktree = computed(() => (currentPr.value ? worktrees.of(currentPr.value) : null))

  /** Looks again, as it may have just been checked out, and says so rather than open nothing. */
  async function openWorktree() {
    const pr = currentPr.value
    const folder = pr ? await worktrees.checkedOutIn(pr) : null
    if (folder) await editor.open({ folder })
    else toast.add({ title: 'This PR isn’t checked out on this machine.' })
  }

  /** GitHub anchors a file in a PR's diff by its path's SHA-256. */
  async function openFileOnGitHub() {
    const pr = currentPr.value
    const path = files.selectedFile.value?.path
    if (!pr || !path) return
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(path))
    const hex = [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('')
    open(`${pr.url}/files#diff-${hex}`)
  }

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
  /** The viewer's review that isn't submitted yet, started here or on the host. */
  const pendingReview = computed(
    () => (currentPr.value && snapshots.value.get(currentPr.value.key)?.pendingReview) || null,
  )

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

  /** Opens a pending comment where it is: its thread here, or the host for a thread that's only in the review. */
  async function openPendingComment(comment: PendingReviewComment) {
    const view = comment.threadKey ? threads.value.find(t => t.thread.key === comment.threadKey) : undefined
    if (!view) {
      open(comment.url)
      return
    }
    if (selection.value.kind === 'folder') await openInPrView(view)
    await openThread(view, comment.id)
  }

  async function discardPendingReview() {
    const pr = currentPr.value
    const review = pendingReview.value
    if (!pr || !review) return
    const { host, engine } = services()
    try {
      await host.deletePendingReview(review.id)
    } catch (e) {
      toast.add({ title: errorText(e), color: 'error' })
      return
    }
    await engine.refresh(pr.key).catch(() => null)
  }

  const checksUrl = () => currentPr.value && `${currentPr.value.url}/checks`

  async function setPrState(target: ChangeablePrState) {
    const pr = currentPr.value
    if (!pr) return
    const { host, engine } = services()
    try {
      for (const change of prStateChanges(pr, target)) await host.changePrState(pr.nodeId, change)
    } catch (e) {
      toast.add({ title: errorText(e), color: 'error' })
    }
    // Also after a failure, since one of two steps may have gone through.
    await engine.refresh(pr.key).catch(() => null)
  }

  /** The people asked to review whose request is still open. Teams aren't picked here, so they're left as they are. */
  const requestedReviewers = computed(() => {
    const snapshot = currentPr.value && snapshots.value.get(currentPr.value.key)
    return snapshot ? openReviewRequests(snapshot).flatMap(r => (r.kind === 'user' ? [r.login] : [])) : []
  })

  /** Asks the newly chosen people and takes back the requests of those no longer chosen. */
  async function setReviewers(chosen: string[]) {
    const pr = currentPr.value
    const { added, removed } = reviewerChanges(requestedReviewers.value, chosen)
    if (!pr || (!added.length && !removed.length)) return
    const { host, engine } = services()
    try {
      if (added.length) await host.requestReviewers(pr.repo, pr.number, added)
      if (removed.length) await host.removeReviewRequests(pr.repo, pr.number, removed)
      toast.add(reviewersChangedToast(added, removed))
    } catch (e) {
      toast.add({ title: errorText(e), color: 'error' })
    }
    // Also after a failure, since asking may have gone through before taking back failed.
    await engine.refresh(pr.key).catch(() => null)
  }

  /** Reads the PR again now, rather than when a sync gets to it. */
  async function refresh() {
    files.reload()
    try {
      await refreshCurrentPr()
    } catch (e) {
      toast.add({ title: errorText(e), color: 'error' })
    }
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
    canOpenInEditor,
    openPr: () => open(prUrl.value),
    openThread: () => open(threadUrl.value),
    openOnGitHub: () => open(currentPr.value?.url),
    openChecks: () => open(checksUrl()),
    setPrState,
    requestedReviewers,
    setReviewers,
    refresh,
    isMine,
    canReview,
    reviewRequested,
    pendingReview,
    startReview,
    openPendingComment,
    discardPendingReview,
    openInEditor: () => void openInEditor(),
    openFileOnGitHub: () => void openFileOnGitHub(),
    worktree,
    openWorktree: () => void openWorktree(),
    copyPath: () => copyPath({ withLines: true }),
    copyPlainPath: () => copyPath({ withLines: false }),
    copyThreadLink: () => copy(threadUrl.value, 'link to thread'),
    copyBranch: () => copy(currentPr.value?.headRef, 'branch name'),
    copyCheckout: () => copy(checkout.value, 'checkout command'),
    copyPrLink: () => copy(prUrl.value, 'link to PR'),
    copyGitHubLink: () => copy(currentPr.value?.url, 'link to GitHub'),
    copyTitle: () => copy(currentPr.value?.title, 'title'),
  }
}
