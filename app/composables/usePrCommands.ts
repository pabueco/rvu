import { TERMINAL_ACTION } from '@core/actions/action'
import { lineSpan, pathWithLines } from '@core/domain/codeLocation'
import { firstChangedLine } from '@core/domain/prFiles'
import { checkoutCommand, githubFileUrl, localCheckoutCommand, prWebUrl, type Provider } from '@core/domain/prLinks'
import { prStateChanges, type ChangeablePrState } from '@core/domain/prStatus'
import { openReviewRequests } from '@core/domain/reviewers'
import { canReview as canReviewPr, isAuthor, isDirectlyRequested } from '@core/domain/roles'
import type { PullRequest, ReviewVerdict } from '@core/domain/types'
import { threadForAgent } from '@core/domain/threadForAgent'
import { withLabels, withoutPendingReview, withPrState, withReviewRequests, withTitle } from '@core/domain/unconfirmed'
import { pendingFileComments, type FileComment } from '@core/views/fileComments'
import { nowIso } from '~/lib/time'
import { openExternal } from '~/platform/tauri'
import { useAppDialogs } from './useAppDialogs'
import { useAttempt } from './useAttempt'
import { useCopy } from './useCopy'
import { useDrafts } from './useDrafts'
import { useEditor } from './useEditor'
import { usePreferences } from './usePreferences'
import { useFiles } from './useFiles'
import { usePrActions } from './usePrActions'
import { useThreadAndFileOnScreen } from './useThreadAndFileOnScreen'
import { requestReplyFocus } from './useThreadNavigation'
import { useWorkspace } from './useWorkspace'
import { useWorktrees } from './useWorktrees'
import { services } from './workspace/services'
import { sendChange } from './workspace/unconfirmed'

const handles = (logins: string[]) =>
  new Intl.ListFormat('en', { type: 'conjunction' }).format(logins.map(login => `@${login}`))

/** Says who was asked, and who was no longer asked. */
function reviewersChangedToast(added: string[], removed: string[]) {
  const stopped = removed.length ? `Stopped asking ${handles(removed)}` : undefined
  if (!added.length) return { title: `${stopped} for review` }
  return { title: `Asked ${handles(added)} for review`, description: stopped && `${stopped}.` }
}

const { currentPr, selection, providerOf, hostNameOf, threadUrlFor, viewer, snapshots, repoLabels } = useWorkspace()
const { checkouts } = usePreferences()
const onScreen = useThreadAndFileOnScreen()

const provider = computed<Provider>(() => (currentPr.value ? providerOf(currentPr.value.repo) : 'github'))
const hostName = computed(() => (currentPr.value ? hostNameOf(currentPr.value.repo) : 'GitHub'))
const prUrl = computed(() => (currentPr.value ? prWebUrl(currentPr.value, provider.value) : null))
const checkout = computed(() => (currentPr.value ? checkoutCommand(currentPr.value, provider.value) : null))
const localCheckout = computed(() => (currentPr.value ? localCheckoutCommand(currentPr.value, provider.value) : null))

const threadUrl = computed(() => (onScreen.thread.value ? threadUrlFor(onScreen.thread.value) : null))

/** The file on screen, otherwise the thread's. */
const editorTarget = computed(() => {
  const file = onScreen.file.value
  if (file) return file.status === 'removed' ? null : { path: file.path, line: firstChangedLine(file) }
  const thread = onScreen.thread.value?.thread
  return thread?.path ? { path: thread.path, line: thread.lineRange?.end ?? null } : null
})

/** The file on screen, otherwise the thread's, with the lines it's about. */
const shownLocation = computed(() => {
  const file = onScreen.file.value
  if (file) return { path: file.path, lines: null }
  const thread = onScreen.thread.value?.thread
  return thread?.path ? { path: thread.path, lines: lineSpan(thread.lineRange) } : null
})

const canOpenInEditor = computed(() => Boolean(editorTarget.value && checkouts.value[currentPr.value?.repo ?? '']))

/** Where the PR on screen is checked out, as last read. */
const worktree = computed(() => (currentPr.value ? useWorktrees().of(currentPr.value) : null))

/** Open and not checked out. Before the repo's worktrees are read nobody knows, so it isn't offered yet. */
const canCheckOut = computed(() => {
  const pr = currentPr.value
  if (!pr || pr.status !== 'open' || !checkouts.value[pr.repo]) return false
  return useWorktrees().worktrees.value[pr.repo] !== undefined && !worktree.value
})

const isMine = computed(() => Boolean(currentPr.value && viewer.value && isAuthor(currentPr.value, viewer.value)))

const titleRequests = ref(0)
/** Goes up each time the title edit is asked for, for the header's title to start it. */
export const titleEditRequest = readonly(titleRequests)

/** A new object each time, so asking twice still counts. For the description on screen. */
const descriptionRequest = shallowRef<{ prKey: string } | null>(null)
export const descriptionEditRequest = readonly(descriptionRequest)

/** Whether the viewer may review the PR on screen. */
const canReview = computed(() => Boolean(currentPr.value && canReviewPr(currentPr.value, viewer.value)))
const reviewRequested = computed(() => {
  const snapshot = currentPr.value && snapshots.value.get(currentPr.value.key)
  return Boolean(snapshot && viewer.value && isDirectlyRequested(snapshot, viewer.value))
})
/** The viewer's review that isn't submitted yet, started here or on the host. */
const pendingReview = computed(
  () => (currentPr.value && snapshots.value.get(currentPr.value.key)?.pendingReview) || null,
)
const pendingComments = computed(() => {
  const snapshot = currentPr.value && snapshots.value.get(currentPr.value.key)
  return snapshot ? pendingFileComments(snapshot) : []
})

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
  const { confirm } = useAppDialogs()
  // Taken here, as it injects, which a key press or a click can't.
  const prActions = usePrActions()

  function copyPath({ withLines }: { withLines: boolean }) {
    const location = shownLocation.value
    if (!location) return
    if (withLines && location.lines) void copy(pathWithLines(location.path, location.lines), 'path and lines')
    else void copy(location.path, 'path')
  }

  /** The code thread on screen. */
  function copyForAgent() {
    const view = onScreen.thread.value
    if (view?.thread.kind === 'code') void copy(threadForAgent(view), 'thread for an agent', { showText: false })
  }

  /** A file opens at the line in the middle of its diff, so the editor shows the same part of it. */
  async function openInEditor() {
    const pr = currentPr.value
    const target = editorTarget.value
    // Read before waiting, as the viewer may move on meanwhile.
    const line = (onScreen.file.value && onScreen.fileLineInView.value?.()) ?? target?.line
    const folder = pr && target ? await useWorktrees().folderOf(pr) : null
    if (folder && target) await editor.open({ folder, file: target.path, line })
  }

  /** Looks again, as it may have just been checked out, and says so rather than open nothing. */
  async function openWorktree() {
    const pr = currentPr.value
    const folder = pr ? await useWorktrees().checkedOutIn(pr) : null
    if (folder) await editor.open({ folder })
    else toast.add({ title: 'This PR isn’t checked out on this machine.' })
  }

  /** Where the PR is checked out, or in `folder`. A shell that's going on the PR is shown instead. */
  function openTerminal(folder?: string) {
    const pr = currentPr.value
    if (pr) void prActions.start(TERMINAL_ACTION, pr, folder ? { folder } : {})
  }

  async function openFileOnGitHub() {
    const pr = currentPr.value
    const path = onScreen.file.value?.path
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

  /** Opens a comment in its thread. */
  async function openComment(comment: Pick<FileComment, 'threadKey' | 'id'>) {
    const view = findThread(comment.threadKey)
    if (!view) return
    if (selection.value.kind === 'folder') await openInPrView(view)
    await openThread(view, comment.id)
  }

  async function discardPendingReview() {
    const pr = currentPr.value
    if (!pr || !pendingReview.value) return

    const count = pendingComments.value.length
    const comments = count === 1 ? 'comment is' : `${count} comments are`
    const discards = await confirm({
      title: 'Discard your pending review?',
      description: `Its ${comments} deleted from GitHub. This can’t be undone.`,
      confirm: 'Discard',
      color: 'error',
    })
    if (!discards) return

    void sendChange({
      prKey: pr.key,
      apply: withoutPendingReview,
      // The one on screen may be a stand-in for a review GitHub hasn't started yet.
      send: async confirmed => {
        const id = confirmed?.pendingReview?.id
        if (id) await services().host.deletePendingReview(id)
      },
      failureTitle: message => `Couldn’t discard the review: ${message}`,
    })
  }

  const checksUrl = () => currentPr.value && `${currentPr.value.url}/checks`

  function setPrState(target: ChangeablePrState) {
    const pr = currentPr.value
    if (!pr) return
    const changes = prStateChanges(pr, target)
    if (!changes.length) return

    void sendChange({
      prKey: pr.key,
      apply: snapshot => withPrState(snapshot, changes),
      send: async () => {
        for (const change of changes) await services().host.changePrState(pr.nodeId, change)
      },
      failureTitle: message => `Couldn’t change the PR’s state: ${message}`,
    })
  }

  /** Asks the people picked and takes back the requests of those unpicked. */
  function setReviewers(added: string[], removed: string[]) {
    const pr = currentPr.value
    if (!pr || !viewer.value || (!added.length && !removed.length)) return
    const request = { added, removed, by: viewer.value.login, at: nowIso() }

    void sendChange({
      prKey: pr.key,
      apply: snapshot => withReviewRequests(snapshot, request),
      send: async () => {
        const { host } = services()
        if (added.length) await host.requestReviewers(pr.repo, pr.number, added)
        if (removed.length) await host.removeReviewRequests(pr.repo, pr.number, removed)
      },
      failureTitle: message => `Couldn’t change the reviewers: ${message}`,
    }).then(result => {
      if (result.ok) toast.add(reviewersChangedToast(added, removed))
    })
  }

  /**
   * Opens the description to edit: its own card, or the top of the main conversation when
   * there's none yet, where it gets written.
   */
  async function editDescription() {
    const pr = currentPr.value
    const view = pr && (findThread(`${pr.key}:description`) ?? mainThread.value)
    if (!pr || !view) return
    // A stack page's conversation, like a folder, leaves descriptions out.
    if (selection.value.kind === 'folder' || selection.value.kind === 'stack') await openInPrView(view)
    else await openThread(view)
    // Its editor only exists after the next render.
    await nextTick()
    descriptionRequest.value = { prKey: pr.key }
  }

  /**
   * Takes the PR rather than reading the one on screen: the click that saved the title
   * may also have opened another PR.
   */
  function setTitle(pr: PullRequest, title: string) {
    void sendChange({
      prKey: pr.key,
      apply: snapshot => withTitle(snapshot, title),
      send: () => services().host.setPrTitle(pr.nodeId, title),
      failureTitle: message => `Couldn’t save the title of ${pr.repo} #${pr.number}: ${message}`,
    })
  }

  /**
   * Adds and takes off labels, by id, as the picker worked them out against what was set
   * when it opened, which leaves alone a label someone else added in the meantime. It takes
   * the PR the picker was opened on, which may no longer be the one on screen.
   */
  function setLabels(pr: PullRequest, added: string[], removed: string[]) {
    if (!added.length && !removed.length) return

    // An id that isn't found yet only shows once the PR is read again.
    const known = [...(repoLabels.value[pr.repo] ?? []), ...pr.labels]
    const addedLabels = added.flatMap(id => known.find(label => label.id === id) ?? [])

    void sendChange({
      prKey: pr.key,
      apply: snapshot => withLabels(snapshot, addedLabels, removed),
      send: async () => {
        const { host } = services()
        if (added.length) await host.addLabels(pr.nodeId, added)
        if (removed.length) await host.removeLabels(pr.nodeId, removed)
      },
      failureTitle: message => `Couldn’t change the labels: ${message}`,
    })
  }

  /** Reads the PR again now, rather than when a sync gets to it. */
  async function refresh() {
    useFiles().reload()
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
      const { kind } = selection.value
      if ((kind === 'folder' || kind === 'stack') && onScreen.thread.value) void openInPrView(onScreen.thread.value)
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
    pendingComments,
    startReview,
    openComment,
    discardPendingReview: () => void discardPendingReview(),
    openInEditor: () => void openInEditor(),
    openFileOnGitHub: () => void openFileOnGitHub(),
    worktree,
    canCheckOut,
    openWorktree: () => void openWorktree(),
    openTerminal,
    copyPath: () => copyPath({ withLines: true }),
    copyPlainPath: () => copyPath({ withLines: false }),
    copyThreadLink: () => copy(threadUrl.value, 'link to thread'),
    copyBranch: () => copy(currentPr.value?.headRef, 'branch name'),
    copyCheckout: () => copy(checkout.value, 'checkout command'),
    copyLocalCheckout: () => copy(localCheckout.value, 'local checkout command'),
    copyPrLink: () => copy(prUrl.value, 'link to PR'),
    copyGitHubLink: () => copy(currentPr.value?.url, 'link to GitHub'),
    copyPrId: () => copy(currentPr.value?.number.toString(), 'PR ID'),
    copyTitle: () => copy(currentPr.value?.title, 'title'),
    copyForAgent,
  }
}
