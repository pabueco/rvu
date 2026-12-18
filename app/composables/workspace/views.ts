import {
  compileRule,
  type LinkRule,
  linkSourceEvents,
  linkSources,
  type PrLinkGroup,
  resolvePrLinks,
} from '@core/domain/commentLinks'
import {
  firstCommentId,
  type Provider,
  PROVIDER_LABELS,
  type ProviderMode,
  resolveProvider,
  threadWebUrl,
} from '@core/domain/prLinks'
import { prProgress, type PrProgress } from '@core/domain/prProgress'
import { titleParserFor } from '@core/domain/prTitle'
import { deriveRole, isAuthor, type PrRole } from '@core/domain/roles'
import { shownStackName } from '@core/domain/stackNames'
import { isYourMove } from '@core/domain/stackTurn'
import { DEFAULT_POLICY, hasGraphiteComment, type StatePolicy } from '@core/domain/threadState'
import { closedPrThreadViews, deriveThreadViews, type ThreadView } from '@core/domain/threadView'
import { prKeyOfThread, type PullRequest, type PullSnapshot } from '@core/domain/types'
import type { ActivityStack } from '@core/views/activity'
import { type FilterableFolder, folderById, isFilterable, isThreadFolder } from '@core/views/folders'
import { buildOverviewItems, groupByTurn, type OverviewItem } from '@core/views/overview'
import { filterByRole, roleCounts, type RoleCounts } from '@core/views/roleFilter'
import { isPage, type PrTab, type StackTab } from '@core/views/selection'
import { buildSidebarRepo, type SidebarInput, type SidebarRepo, stackMembership } from '@core/views/sidebar'
import { stackComparison, stackLookKey } from '@core/views/stackReferences'
import { buildStackViews, type StackView } from '@core/views/stacks'
import { prGroupHeader, type PrGroupHeader } from '@core/views/threadCard'
import { groupByStackAndPr, type GroupNode, type StackRef } from '@core/views/threadGroups'
import {
  inboxView,
  needsYouByPr,
  needsYouSinceByPr,
  runView,
  THREAD_SORTS,
  type ViewDefinition,
  type ViewGroup,
  viewOf,
  waitingView,
} from '@core/views/threadViews'
import { overviewRepoPreference, providerModesPreference } from '../preferences/settings'
import { stackNamesEnabled } from '../useLlm'
import { usePreferences } from '../usePreferences'
import {
  graphiteCheckouts,
  local,
  localBranches,
  repos,
  savedStackNames,
  selectedThreadKey,
  selection,
  snapshots,
  stackTab,
  prTab,
  syncStates,
  viewer,
} from './state'

// What the panes show, worked out from the state and the preferences. Nothing here writes.

const {
  folderViews,
  folderSorts,
  folderFilters,
  ignoredLogins,
  countedBots,
  reviewBots,
  requireAllApprovals,
  linkRules,
  titleFormat,
} = usePreferences()

/** The repo the Overview shows, or null for all of them, as for one that's been removed. */
export const overviewRepo = computed(() => {
  const repo = overviewRepoPreference.ref.value
  return repo && repos.value.includes(repo) ? repo : null
})

export const policy = computed<StatePolicy>(() => ({
  ...DEFAULT_POLICY,
  ignoredLogins: ignoredLogins.value,
  countedBots: countedBots.value,
}))

/** Every thread with its state. Everything the panes show is a view over this. */
export const threads = computed<ThreadView[]>(() => {
  const me = viewer.value
  if (!me) return []
  return deriveThreadViews({
    snapshots: snapshots.value.values(),
    viewer: me,
    local: local.value,
    policy: policy.value,
    approvalRules: { reviewBots: reviewBots.value, requireAllApprovals: requireAllApprovals.value },
  })
})

/**
 * A closed PR's threads, derived when first asked for and kept until what they come from
 * changes, so `threads` and all it feeds keep to open PRs.
 */
const closedPrThreads = computed(() => {
  const all = snapshots.value
  const me = viewer.value
  const context = me && { viewer: me, local: local.value, policy: policy.value }
  const derived = new Map<string, ThreadView[]>()
  return (prKey: string): ThreadView[] => {
    const snapshot = all.get(prKey)
    if (!snapshot || snapshot.pr.status === 'open' || !context) return []

    let views = derived.get(prKey)
    if (!views) {
      views = closedPrThreadViews(snapshot, context)
      derived.set(prKey, views)
    }
    return views
  }
})

/** What PR view lists: every open PR's threads, and a closed PR's while its page is shown. */
export const pageThreads = computed<ThreadView[]>(() => {
  const current = selection.value
  const closed = current.kind === 'pr' ? closedPrThreads.value(current.prKey) : []
  return closed.length ? [...threads.value, ...closed] : threads.value
})

/** Every thread of one PR, also a closed one, whatever the panes show of it. */
export const threadsOfPr = (prKey: string): ThreadView[] => [
  ...threads.value.filter(view => view.pr.key === prKey),
  ...closedPrThreads.value(prKey),
]

const needsYouCounts = computed(() => needsYouByPr(threads.value))
const needsYouSince = computed(() => needsYouSinceByPr(threads.value))

export const titleParser = computed(() => titleParserFor(titleFormat.value))

/** What each repo's sidebar section and stacks are built from, so both say the same. */
const repoInputs = computed<SidebarInput[]>(() => {
  const me = viewer.value
  if (!me) return []
  const byRepo = new Map<string, PullSnapshot[]>()
  for (const s of snapshots.value.values()) {
    const list = byRepo.get(s.pr.repo)
    if (list) list.push(s)
    else byRepo.set(s.pr.repo, [s])
  }
  const counts = needsYouCounts.value
  const since = needsYouSince.value
  return repos.value.map(repo => ({
    repo,
    snapshots: byRepo.get(repo) ?? [],
    viewer: me,
    needsYou: key => counts.get(key) ?? 0,
    needsYouSince: key => since.get(key) ?? null,
    localBranches: localBranches.value[repo],
    titleParser: titleParser.value,
    reviewBots: reviewBots.value,
    requireAllApprovals: requireAllApprovals.value,
    stackName: keys => shownStackName(keys, savedStackNames.value[repo] ?? [], stackNamesEnabled.value),
  }))
})

export const sidebar = computed<SidebarRepo[]>(() => repoInputs.value.map(buildSidebarRepo))

/** Every stack by repo, with everyone's PRs together, as stack view shows them. */
export const stackViews = computed(
  () => new Map<string, StackView[]>(repoInputs.value.map(input => [input.repo, buildStackViews(input)])),
)

/** What the Overview can list, by repo. */
export const overviewItems = computed(
  () =>
    new Map<string, OverviewItem[]>(
      repoInputs.value.map(input => [input.repo, buildOverviewItems(input, stackViews.value.get(input.repo) ?? [])]),
    ),
)

/** The stack a PR is part of, if any. */
export function stackContaining(prKey: string): StackView | null {
  const repo = snapshots.value.get(prKey)?.pr.repo
  if (!repo) return null
  return stackViews.value.get(repo)?.find(stack => stack.members.some(m => m.pr.key === prKey)) ?? null
}

/** A stack as the thread views and Activity look it up: its key, title, PRs top first, and tone. */
export const stackLookup = (stack: StackView): ActivityStack => ({
  key: stack.key,
  title: stack.title,
  prKeys: stack.members.map(m => m.pr.key),
  tone: stack.tone,
})

const currentView = computed(() =>
  viewOf(
    selection.value,
    prKey => snapshots.value.get(prKey)?.pr,
    prKey => {
      const stack = stackContaining(prKey)
      return stack && stackLookup(stack)
    },
  ),
)

/**
 * A PR's role, worked out when asked for. Most PRs are never in these lists, and working
 * one out reads all of its messages for mentions.
 */
export const roleOf = computed(() => {
  const all = snapshots.value
  const me = viewer.value
  const known = new Map<string, PrRole>()
  return (prKey: string): PrRole => {
    let role = known.get(prKey)
    if (!role) {
      const snapshot = all.get(prKey)
      role = snapshot && me ? deriveRole(snapshot, me) : 'other'
      known.set(prKey, role)
    }
    return role
  }
})

export const filterableFolder = computed<FilterableFolder | null>(() => {
  const current = selection.value
  return current.kind === 'folder' && isFilterable(current.id) ? current.id : null
})

export const currentGroups = computed<ViewGroup[]>(() => {
  const view = currentView.value
  if (!view) return []
  const folder = filterableFolder.value
  const visible = folder ? filterByRole(threads.value, folderFilters.value[folder], roleOf.value) : pageThreads.value
  return runView(withFolderSort(view), visible)
})

/** Counts and the menu bar keep a view's own order, so only the list applies the folder's sort. */
function withFolderSort(view: ViewDefinition): ViewDefinition {
  const current = selection.value
  if (current.kind !== 'folder' || !isThreadFolder(current.id)) return view
  return { ...view, sort: THREAD_SORTS[folderSorts.value[current.id]] }
}

/** Counted before filtering, so each tab says what it would show. */
export const currentRoleCounts = computed<RoleCounts | null>(() => {
  const view = currentView.value
  if (!view || !filterableFolder.value) return null
  return roleCounts(
    runView(view, threads.value).flatMap(g => g.threads),
    roleOf.value,
  )
})

export const stackOf = computed(() => {
  const membership = stackMembership(sidebar.value)
  return (prKey: string): StackRef | null => membership.get(prKey) ?? null
})

/** The thread list as a tree, when it's a folder of threads in its grouped view. */
export const currentThreadTree = computed<GroupNode<ThreadView>[] | null>(() => {
  const current = selection.value
  if (
    current.kind !== 'folder' ||
    folderById(current.id).list !== 'threads' ||
    folderViews.value[current.id] !== 'grouped'
  )
    return null
  return groupByStackAndPr(
    currentGroups.value.flatMap(g => g.threads),
    t => t.pr.key,
    stackOf.value,
  )
})

/** Stacks and PRs in every repo where it's the viewer's move, merging included. */
export const yourMoves = computed(() =>
  groupByTurn([...overviewItems.value.values()].flat(), 'activity')
    .filter(g => isYourMove(g.turn))
    .reduce((count, g) => count + g.items.length, 0),
)

/** Repos with nothing to show yet because their first sync hasn't finished, rather than having no PRs. */
export const loadingRepos = computed(() => {
  const withPrs = new Set([...snapshots.value.values()].map(s => s.pr.repo))
  return repos.value.filter(repo => {
    const state = syncStates.value[repo]
    const neverSynced = !state || (state.lastSyncedAt === null && state.error === null)
    return !withPrs.has(repo) && neverSynced
  })
})

export const inboxThreads = computed(() => runView(inboxView, threads.value)[0]!.threads)
export const waitingThreads = computed(() => runView(waitingView, threads.value)[0]!.threads)

export const folderCounts = computed(() => ({
  inbox: inboxThreads.value.length,
  waiting: waitingThreads.value.length,
}))

/** A thread by its key, on a closed PR too, so opening one shows its PR's page with it. */
export function findThread(threadKey: string | null | undefined): ThreadView | null {
  if (!threadKey) return null
  const isIt = (view: ThreadView) => view.thread.key === threadKey
  return pageThreads.value.find(isIt) ?? closedPrThreads.value(prKeyOfThread(threadKey)).find(isIt) ?? null
}

export const selectedThread = computed(() => findThread(selectedThreadKey.value))

/** The tab of the PR or stack page on screen. Null elsewhere. */
export const pageTab = computed<PrTab | StackTab | null>(() => {
  const current = selection.value
  if (current.kind === 'pr') return prTab.value
  if (current.kind === 'stack') return stackTab.value
  return null
})

/** Shows a tab both pages have, on the PR or stack page on screen. */
export function showPageTab(tab: PrTab & StackTab) {
  if (selection.value.kind === 'stack') stackTab.value = tab
  else prTab.value = tab
}

/** The PR the panes are about: the selected one, or the one the open thread is on. */
export const currentPr = computed<PullRequest | null>(() => {
  const current = selection.value
  if (current.kind === 'pr') return snapshots.value.get(current.prKey)?.pr ?? null
  if (isPage(current)) return null
  // Only Conversation and Search have a PR on screen, the open thread's.
  if (current.kind === 'stack' && stackTab.value !== 'conversation' && stackTab.value !== 'search') return null
  return selectedThread.value?.pr ?? null
})

export const mainThread = computed(
  () => pageThreads.value.find(t => t.pr.key === currentPr.value?.key && t.thread.kind === 'main') ?? null,
)

/** The stack the stack page shows. */
export const selectedStack = computed<StackView | null>(() => {
  const current = selection.value
  return current.kind === 'stack' ? stackContaining(current.prKey) : null
})

export const currentStack = computed<StackView | null>(() => {
  const pr = currentPr.value
  return pr ? stackContaining(pr.key) : null
})

export const currentSnapshot = computed(() =>
  currentPr.value ? (snapshots.value.get(currentPr.value.key) ?? null) : null,
)

/** Whether the viewer wrote the current PR. */
export const ownsCurrentPr = computed(() =>
  Boolean(currentPr.value && viewer.value && isAuthor(currentPr.value, viewer.value)),
)

/** What a PR or stack page is about, with the snapshot its re-review picker compares. */
export type Subject =
  | { kind: 'pr'; key: string; snapshot: PullSnapshot }
  | { kind: 'stack'; key: string; stack: StackView; snapshot: PullSnapshot }

/** The selected PR, or the selected stack compared as one PR. Null elsewhere, as in a folder. */
export const currentSubject = computed<Subject | null>(() => {
  const current = selection.value
  if (current.kind === 'pr') {
    const snapshot = snapshots.value.get(current.prKey)
    return snapshot ? { kind: 'pr', key: current.prKey, snapshot } : null
  }

  const stack = selectedStack.value
  if (current.kind !== 'stack' || !stack) return null

  const members = stack.members.flatMap(m => snapshots.value.get(m.pr.key) ?? [])
  if (members.length === 0) return null

  return { kind: 'stack', key: stackLookKey(current.prKey), stack, snapshot: stackComparison(members) }
})

/** The subject's threads: the PR's, or every member's of the stack. */
export const subjectThreads = computed(() => {
  const subject = currentSubject.value
  if (!subject) return []

  const keys = new Set(subject.kind === 'stack' ? subject.stack.members.map(m => m.pr.key) : [subject.key])
  return pageThreads.value.filter(view => keys.has(view.pr.key))
})

/** Whether the viewer wrote the subject's PR, or a stack's top PR. */
export const ownsSubject = computed(() => {
  const pr = currentSubject.value?.snapshot.pr
  return Boolean(pr && viewer.value && isAuthor(pr, viewer.value))
})

const sources = computed(() => linkSources(linkRules.value))

/** Links that tools posted on the current PR, such as its Linear issues. */
export const currentPrLinks = computed<PrLinkGroup[]>(() =>
  currentSnapshot.value ? resolvePrLinks(currentSnapshot.value, sources.value) : [],
)

/** Comments on the current PR that its links come from, with the label of their group. */
export const currentLinkComments = computed(() =>
  currentSnapshot.value ? linkSourceEvents(currentSnapshot.value, sources.value) : new Map<string, string>(),
)

/** How many open PRs a rule would show links on, so a new one can be judged before saving. */
export function linkRuleReach(rule: LinkRule): number {
  const source = compileRule(rule)
  return [...snapshots.value.values()].filter(s => s.pr.status === 'open' && resolvePrLinks(s, [source]).length > 0)
    .length
}

const reposWithGraphiteComments = computed(() => {
  const found = new Set<string>()
  for (const s of snapshots.value.values()) {
    if (!found.has(s.pr.repo) && hasGraphiteComment(s)) found.add(s.pr.repo)
  }
  return found
})

export const providerModeOf = (repo: string): ProviderMode => providerModesPreference.ref.value[repo] ?? 'auto'

const graphiteDetected = (repo: string) =>
  Boolean(graphiteCheckouts.value[repo]) || reposWithGraphiteComments.value.has(repo)

export const providerOf = (repo: string): Provider => resolveProvider(providerModeOf(repo), graphiteDetected(repo))

export const hostNameOf = (repo: string): string => PROVIDER_LABELS[providerOf(repo)]

/** Each listed PR's progress, so a PR shows the same glyph wherever it's named. */
const progressByPr = computed(() => {
  const found = new Map<string, PrProgress | null>()
  for (const repo of sidebar.value) {
    for (const group of repo.groups) {
      for (const item of group.items) {
        const prs = item.kind === 'pr' ? [item.item] : item.members
        for (const pr of prs) found.set(pr.pr.key, pr.progress)
      }
    }
  }
  return found
})

/** The progress of the PR on screen, as the sidebar shows it. */
export const currentProgress = computed<PrProgress | null>(() =>
  currentPr.value ? (progressByPr.value.get(currentPr.value.key) ?? null) : null,
)

/** A PR's progress as the lists show it, or worked out the same way for one they lack or haven't read yet. */
export function progressOf(snapshot: PullSnapshot): PrProgress | null {
  const listed = progressByPr.value.get(snapshot.pr.key)
  if (listed) return listed

  const me = viewer.value
  if (!me) return null
  return prProgress(snapshot, {
    viewer: me,
    role: deriveRole(snapshot, me),
    needsYou: 0,
    reviewBots: reviewBots.value,
    requireAllApprovals: requireAllApprovals.value,
  })
}

export const prHeaderOf = (prKey: string): PrGroupHeader | null => {
  const pr = snapshots.value.get(prKey)?.pr
  return pr ? prGroupHeader(pr, titleParser.value, progressByPr.value.get(prKey) ?? null) : null
}

/** Where a thread lives on the web, on its repo's provider. */
export function threadUrlFor(view: ThreadView): string {
  const snapshot = snapshots.value.get(view.pr.key)
  return threadWebUrl({
    thread: view.thread,
    pr: view.pr,
    commentId: snapshot && firstCommentId(snapshot, view.thread.key),
    provider: providerOf(view.pr.repo),
  })
}
