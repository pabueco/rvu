import { labelChanges, reviewerChanges } from '@core/domain/bulkEdit'
import { lineSpan, pathWithLines } from '@core/domain/codeLocation'
import { firstChangedLine } from '@core/domain/prFiles'
import { checkoutCommand, githubFileUrl, prWebUrl, type Provider } from '@core/domain/prLinks'
import { prStateChanges, type ChangeablePrState } from '@core/domain/prStatus'
import { openReviewRequests } from '@core/domain/reviewers'
import { isAuthor, isDirectlyRequested } from '@core/domain/roles'
import type { PullRequest, ReviewVerdict } from '@core/domain/types'
import type { FileComment } from '@core/views/fileComments'
import { openExternal } from '~/platform/tauri'
import { useAttempt } from './useAttempt'
import { useCopy } from './useCopy'
import { useDrafts } from './useDrafts'
import { useEditor } from './useEditor'
import { usePreferences } from './usePreferences'
import { usePrFiles } from './usePrFiles'
import { requestReplyFocus } from './useThreadNavigation'
import { useWorkspace } from './useWorkspace'
import { useWorktrees } from './useWorktrees'
import { services } from './workspace/services'

const handles = (logins: string[]) =>
  new Intl.ListFormat('en', { type: 'conjunction' }).format(logins.map(login => `@${login}`))

/** Says who was asked, and who was no longer asked. */
function reviewersChangedToast(added: string[], removed: string[]) {
  const stopped = removed.length ? `Stopped asking ${handles(removed)}` : undefined
  if (!added.length) return { title: `${stopped} for review` }
  return { title: `Asked ${handles(added)} for review`, description: stopped && `${stopped}.` }
}

const { currentPr, selectedThread, selection, providerOf, hostNameOf, threadUrlFor, viewer, snapshots } = useWorkspace()
const { checkouts } = usePreferences()

const provider = computed<Provider>(() => (currentPr.value ? providerOf(currentPr.value.repo) : 'github'))
const hostName = computed(() => (currentPr.value ? hostNameOf(currentPr.value.repo) : 'GitHub'))
const prUrl = computed(() => (currentPr.value ? prWebUrl(currentPr.value, provider.value) : null))
const checkout = computed(() => (currentPr.value ? checkoutCommand(currentPr.value, provider.value) : null))

const threadUrl = computed(() => (selectedThread.value ? threadUrlFor(selectedThread.value) : null))

/** The file in the Files tab, otherwise the open thread's. */
const editorTarget = computed(() => {
  const files = usePrFiles()
  const file = files.shown.value ? files.selectedFile.value : null
  if (file) return file.status === 'removed' ? null : { path: file.path, line: firstChangedLine(file) }
  const thread = files.shown.value ? null : selectedThread.value?.thread
  return thread?.path ? { path: thread.path, line: thread.lineRange?.end ?? null } : null
})

/** The file on screen: the Files tab's, otherwise the open thread's, with the lines it's about. */
const shownLocation = computed(() => {
  const files = usePrFiles()
  if (files.shown.value) {
    const path = files.selectedFile.value?.path
    return path ? { path, lines: null } : null
  }
  const thread = selectedThread.value?.thread
  return thread?.path ? { path: thread.path, lines: lineSpan(thread.lineRange) } : null
})

const canOpenInEditor = computed(() => Boolean(editorTarget.value && checkouts.value[currentPr.value?.repo ?? '']))

/** Where the PR on screen is checked out, as last read. */
const worktree = computed(() => (currentPr.value ? useWorktrees().of(currentPr.value) : null))

const isMine = computed(() => Boolean(currentPr.value && viewer.value && isAuthor(currentPr.value, viewer.value)))

const titleRequests = ref(0)
/** Goes up each time the title edit is asked for, for the header's title to start it. */
export const titleEditRequest = readonly(titleRequests)

/** A new object each time, so asking twice still counts. For the description on screen. */
const descriptionRequest = shallowRef<{ prKey: string } | null>(null)
export const descriptionEditRequest = readonly(descriptionRequest)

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

/** The people asked to review whose request is still open. Teams aren't picked here, so they're left as they are. */
const requestedReviewers = computed(() => {
  const snapshot = currentPr.value && snapshots.value.get(currentPr.value.key)
  return snapshot ? openReviewRequests(snapshot).flatMap(r => (r.kind === 'user' ? [r.login] : [])) : []
})

const open = (url: string | null | undefined) => {
  if (url) void openExternal(url)
}

/** Opening and copying things about the current PR, for its header, menus and shortcuts. */
export function usePrCommands() {
  const { openInPrView, findThread, mainThread, openThread, refreshCurrentPr } = useWorkspace()
  const copy = useCopy()
  const toast = useToast()
  const attempt = useAttempt()
  const editor = useEditor()

  function copyPath({ withLines }: { withLines: boolean }) {
    const location = shownLocation.value
    if (!location) return
    if (withLines && location.lines) void copy(pathWithLines(location.path, location.lines), 'path and lines')
    else void copy(location.path, 'path')
  }

  async function openInEditor() {
    const pr = currentPr.value
    const target = editorTarget.value
    const folder = pr && target ? await useWorktrees().folderOf(pr) : null
    if (folder && target) await editor.open({ folder, file: target.path, line: target.line })
  }

  /** Looks again, as it may have just been checked out, and says so rather than open nothing. */
  async function openWorktree() {
    const pr = currentPr.value
    const folder = pr ? await useWorktrees().checkedOutIn(pr) : null
    if (folder) await editor.open({ folder })
    else toast.add({ title: 'This PR isn’t checked out on this machine.' })
  }

  async function openFileOnGitHub() {
    const pr = currentPr.value
    const path = usePrFiles().selectedFile.value?.path
    if (pr && path) open(await githubFileUrl(pr.url, path))
  }

  /**
   * Opens the main thread, among the rest of the PR, with its reply box set to write a
   * review. Without a verdict, one already picked stays, otherwise it's a comment.
   * Nothing is sent: that's still up to the person.
   */
  async function startReview(verdict?: ReviewVerdict) {
    const main = mainThread.value
    if (!main || !canReview.value) return
    const { drafts, setReview } = useDrafts()
    await setReview(main, verdict ?? drafts.value.get(main.thread.key)?.review ?? 'comment')
    if (selection.value.kind === 'folder') await openInPrView(main)
    else await openThread(main)
    // The reply box for that thread only exists after the next render.
    await nextTick()
    requestReplyFocus()
  }

  /** Opens a comment where it is: its thread here, or the host for a thread that exists only in the pending review. */
  async function openComment(comment: Pick<FileComment, 'threadKey' | 'id' | 'url'>) {
    const view = findThread(comment.threadKey)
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
    if (!(await attempt(() => host.deletePendingReview(review.id)))) return
    await engine.refresh(pr.key).catch(() => null)
  }

  const checksUrl = () => currentPr.value && `${currentPr.value.url}/checks`

  async function setPrState(target: ChangeablePrState) {
    const pr = currentPr.value
    if (!pr) return
    const { host, engine } = services()
    await attempt(async () => {
      for (const change of prStateChanges(pr, target)) await host.changePrState(pr.nodeId, change)
    })
    // Also after a failure, since one of two steps may have gone through.
    await engine.refresh(pr.key).catch(() => null)
  }

  /** Asks the newly chosen people and takes back the requests of those no longer chosen. */
  async function setReviewers(chosen: string[]) {
    const pr = currentPr.value
    const { added, removed } = reviewerChanges(requestedReviewers.value, chosen)
    if (!pr || (!added.length && !removed.length)) return
    const { host, engine } = services()
    const asked = await attempt(async () => {
      if (added.length) await host.requestReviewers(pr.repo, pr.number, added)
      if (removed.length) await host.removeReviewRequests(pr.repo, pr.number, removed)
    })
    if (asked) toast.add(reviewersChangedToast(added, removed))
    // Also after a failure, since asking may have gone through before taking back failed.
    await engine.refresh(pr.key).catch(() => null)
  }

  /**
   * Opens the description to edit: its own card, or the top of the main conversation when
   * there's none yet, where it gets written.
   */
  async function editDescription() {
    const pr = currentPr.value
    const view = pr && (findThread(`${pr.key}:description`) ?? mainThread.value)
    if (!pr || !view) return
    if (selection.value.kind === 'folder') await openInPrView(view)
    else await openThread(view)
    // Its editor only exists after the next render.
    await nextTick()
    descriptionRequest.value = { prKey: pr.key }
  }

  /**
   * Takes the PR rather than reading the one on screen: the click that saved the title
   * may also have opened another PR.
   */
  async function setTitle(pr: PullRequest, title: string): Promise<boolean> {
    const { host, engine } = services()
    const saved = await attempt(
      () => host.setPrTitle(pr.nodeId, title),
      message => `Couldn’t save the title of ${pr.repo} #${pr.number}: ${message}`,
      () => void setTitle(pr, title),
    )
    if (saved) await engine.refresh(pr.key).catch(() => null)
    return saved
  }

  /**
   * Goes from the labels set when the picker opened to the ones picked, by id. Going by
   * what was set at open leaves alone a label someone else added in the meantime. It takes
   * the PR the picker was opened on, which may no longer be the one on screen.
   */
  async function setLabels(pr: PullRequest, before: string[], after: string[]) {
    const { added, removed } = labelChanges(before, after)
    if (!added.length && !removed.length) return
    const { host, engine } = services()
    await attempt(async () => {
      if (added.length) await host.addLabels(pr.nodeId, added)
      if (removed.length) await host.removeLabels(pr.nodeId, removed)
    })
    // Also after a failure, since adding may have gone through before taking off failed.
    await engine.refresh(pr.key).catch(() => null)
  }

  /** Reads the PR again now, rather than when a sync gets to it. */
  async function refresh() {
    usePrFiles().reload()
    await attempt(refreshCurrentPr)
  }

  /** Reads a PR again in the background. Nobody asked for it, so a failure is only logged. */
  async function refreshPr(prKey: string) {
    try {
      await services().engine.refresh(prKey)
    } catch (e) {
      console.warn('Refreshing the PR failed', e)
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
    setLabels,
    setTitle,
    editTitle: () => titleRequests.value++,
    editDescription,
    refresh,
    refreshPr,
    isMine,
    canReview,
    reviewRequested,
    pendingReview,
    startReview,
    openComment,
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
