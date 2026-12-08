import { sourceShowsPlace, type FileChange } from '@core/domain/prFiles'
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
import { placeInCombined } from '@core/views/stackFiles'
import { mainLine, type StackView } from '@core/views/stacks'
import { useWorkspace } from '../useWorkspace'
import { differing, source, state } from './load'
import { stackDiff, stackSubject } from './stack'

export const commentFilter = shallowRef<CommentFilter | null>(null)
export const hideResolved = ref(false)
/** What the viewer opened or closed by hand in the diff, by card key, for as long as the app runs. */
export const foldChoices = shallowRef(new Map<string, FoldChoice>())
/** A new comment to bring into view and focus, once its file's diff shows it. */
export const revealRequest = shallowRef<{ key: string } | null>(null)

/**
 * The main line's code threads, placed in the stack's combined diff. Comments only in a pending review
 * stay off it: they belong to a review in progress on one PR, whose own Files tab shows them.
 */
function stackDiffThreads(stack: StackView): DiffThread[] {
  const { snapshots, threads, viewer, policy } = useWorkspace()
  const diff = stackDiff.value
  const me = viewer.value
  if (!diff || !me) return []

  const combined = byPath(diff.files)
  return mainLine(stack).flatMap(({ pr }) => {
    const snapshot = snapshots.value.get(pr.key)
    if (!snapshot) return []

    const own = byPath(diff.ownFiles.get(pr.key) ?? [])
    return diffThreadsOf(snapshot, threads.value, me, policy.value.ignoredLogins)
      .filter(thread => thread.view !== null)
      .map(thread => ({
        ...thread,
        place: placeInCombined(thread.place, own.get(thread.path), combined.get(thread.path)),
      }))
  })
}

const byPath = (files: FileChange[]) => new Map(files.map(file => [file.path, file]))

/** Every code thread of the PR or stack on screen, before the Comments filter. */
const allDiffThreads = computed<DiffThread[]>(() => {
  // The PR loader's state may still hold the PR a stack page was opened from, whose threads aren't the stack's.
  const stack = stackSubject.value
  if (stack) return stackDiffThreads(stack.stack)

  const { snapshots, pageThreads, viewer, policy } = useWorkspace()
  const snapshot = state.value && snapshots.value.get(state.value.prKey)
  return snapshot && viewer.value
    ? diffThreadsOf(snapshot, pageThreads.value, viewer.value, policy.value.ignoredLogins)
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

/** Whether the version on screen can show a comment at this place of the file. */
export const showsPlace = (path: string, place: CommentPlace | null) =>
  sourceShowsPlace(source.value, differing.value, path, place)

export function setFold(item: CommentItem, collapsed: boolean) {
  foldChoices.value = new Map(foldChoices.value).set(item.key, { collapsed, settled: settledOf(item) })
}

/** A state change clears what was chosen before it, or going back would bring the old choice back. */
export function dropStaleFoldChoices() {
  watch(allDiffThreads, threads => {
    foldChoices.value = withoutStaleChoices(foldChoices.value, threads)
  })
}

/**
 * Comments can be written where they can show: in Local, only on files whose content is GitHub's.
 * Never in a stack's diff, which is no one PR's.
 */
export const canCommentOn = (path: string) => !stackSubject.value && showsPlace(path, { subject: 'file' })

/** The file's threads the version on screen can place. */
export function threadsShownFor(path: string): DiffThread[] {
  return diffThreads.value.filter(t => t.path === path && showsPlace(path, t.place))
}

/** The file's threads Local can't place, for pointing to Remote. */
export function hiddenThreadCount(path: string): number {
  if (source.value !== 'local') return 0
  return diffThreads.value.filter(t => t.path === path).length - threadsShownFor(path).length
}
