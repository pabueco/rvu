import type { CommentPlace } from '@core/domain/types'
import { settledOf, withoutStaleChoices, type FoldChoice } from '@core/views/commentCollapse'
import {
  commentMenu as commentMenuOf,
  diffThreadsOf,
  shownThreads,
  threadCountsByPath,
  type CommentFilter,
  type CommentItem,
  type DiffThread,
} from '@core/views/diffComments'
import { useWorkspace } from '../useWorkspace'
import { differing, source, state } from './load'

export const commentFilter = shallowRef<CommentFilter | null>(null)
export const hideResolved = ref(false)
/** What the viewer opened or closed by hand in the diff, by card key, for as long as the app runs. */
export const foldChoices = shallowRef(new Map<string, FoldChoice>())
/** A new comment to bring into view and focus, once its file's diff shows it. */
export const revealRequest = shallowRef<{ key: string } | null>(null)

/** Every code thread of the PR on screen, before the Comments filter. */
const allDiffThreads = computed<DiffThread[]>(() => {
  const { snapshots, threads, viewer, policy } = useWorkspace()
  const snapshot = state.value && snapshots.value.get(state.value.prKey)
  return snapshot && viewer.value
    ? diffThreadsOf(snapshot, threads.value, viewer.value, policy.value.ignoredLogins)
    : []
})

const commentOptions = computed(() => {
  const { policy, viewer } = useWorkspace()
  return {
    filter: commentFilter.value,
    hideResolved: hideResolved.value,
    countedBots: policy.value.countedBots,
    viewerLogin: viewer.value?.login ?? '',
  }
})

export const diffThreads = computed(() => shownThreads(allDiffThreads.value, commentOptions.value))
export const commentMenu = computed(() => commentMenuOf(allDiffThreads.value, commentOptions.value))
export const threadCounts = computed(() => threadCountsByPath(diffThreads.value))

/** Comments are about GitHub's version, so the difference shows none. */
export const canComment = computed(() => source.value !== 'difference')

/** The comment filter only applies where comments show. */
export const commentPaths = computed(() =>
  commentFilter.value && canComment.value ? new Set(diffThreads.value.map(t => t.path)) : null,
)

/** A person picked in the Comments menu took no part on this PR. */
export const commentFilterMisses = computed(() => commentFilter.value?.kind === 'person' && !diffThreads.value.length)

/**
 * Locally, a file's new side has GitHub's line numbers only while its content is the same.
 * Its old side is the local merge base, which can differ from GitHub's.
 */
const showsInLocal = (place: CommentPlace | null) =>
  place !== null && (place.subject === 'file' || place.side === 'new')

/** Whether the version on screen can show a comment at this place of the file. */
export function showsPlace(path: string, place: CommentPlace | null): boolean {
  if (source.value === 'remote') return true
  if (source.value === 'difference' || differing.value.has(path)) return false
  return showsInLocal(place)
}

export function setFold(item: CommentItem, collapsed: boolean) {
  foldChoices.value = new Map(foldChoices.value).set(item.key, { collapsed, settled: settledOf(item) })
}

/** A state change clears what was chosen before it, or going back would bring the old choice back. */
export function dropStaleFoldChoices() {
  watch(allDiffThreads, threads => {
    foldChoices.value = withoutStaleChoices(foldChoices.value, threads)
  })
}

/** Comments can be written where they can show: in Local, only on files whose content is GitHub's. */
export const canCommentOn = (path: string) => showsPlace(path, { subject: 'file' })

/** The file's threads the version on screen can place. */
export function threadsShownFor(path: string): DiffThread[] {
  return diffThreads.value.filter(t => t.path === path && showsPlace(path, t.place))
}

/** The file's threads Local can't place, for pointing to Remote. */
export function hiddenThreadCount(path: string): number {
  if (source.value !== 'local') return 0
  return diffThreads.value.filter(t => t.path === path).length - threadsShownFor(path).length
}
