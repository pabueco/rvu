import { sourceShowsPlace, type FileChange } from '@core/domain/prFiles'
import type { CommentPlace } from '@core/domain/types'
import { settledOf, withoutStaleChoices, type FoldChoice, type Settled } from '@core/views/commentCollapse'
import {
  commentMenu as commentMenuOf,
  countsByPath,
  diffThreadsOf,
  itemCountsByPath,
  shownItems,
  shownThreads,
  type CommentFilter,
  type CommentItem,
  type DiffThread,
} from '@core/views/diffComments'
import { shownReferences, type DiffItem } from '@core/views/diffItems'
import { placeInCombined } from '@core/views/stackFiles'
import { mainLine, type StackView } from '@core/views/stacks'
import { useReports } from '../useReports'
import { useWorkspace } from '../useWorkspace'
import { allDiffItems } from './items'
import { differing, source, state } from './load'
import { stackDiff, stackSubject } from './stack'

export const commentFilter = shallowRef<CommentFilter | null>(null)
export const hideResolved = ref(false)
/** What the viewer opened or closed by hand in the diff, by card key, for as long as the app runs. */
export const foldChoices = shallowRef(new Map<string, FoldChoice>())
/** A new comment to bring into view and focus, once its file's diff shows it. */
export const revealRequest = shallowRef<{ key: string } | null>(null)

/** The main line's code threads, placed in the stack's combined diff. */
function stackDiffThreads(stack: StackView): DiffThread[] {
  const { snapshots, threads, policy } = useWorkspace()
  const diff = stackDiff.value
  if (!diff) return []

  const combined = byPath(diff.files)
  return mainLine(stack).flatMap(({ pr }) => {
    const snapshot = snapshots.value.get(pr.key)
    if (!snapshot) return []

    const own = byPath(diff.ownFiles.get(pr.key) ?? [])
    return diffThreadsOf(snapshot, threads.value, policy.value.ignoredLogins).map(thread => ({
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

  const { snapshots, pageThreads, policy } = useWorkspace()
  const snapshot = state.value && snapshots.value.get(state.value.prKey)
  return snapshot ? diffThreadsOf(snapshot, pageThreads.value, policy.value.ignoredLogins) : []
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
const diffItems = computed(() => shownItems(allDiffItems.value, commentOptions.value))
export const commentMenu = computed(() => commentMenuOf(allDiffThreads.value, allDiffItems.value, commentOptions.value))
export const threadCounts = computed(() => countsByPath(diffThreads.value))
export const itemCounts = computed(() => itemCountsByPath(diffItems.value))

/** Comments are about GitHub's version, so the difference shows none. */
export const canComment = computed(() => source.value !== 'difference')

/** The comment filter only applies where comments show. */
export const commentPaths = computed(() =>
  commentFilter.value && canComment.value
    ? new Set([...diffThreads.value, ...diffItems.value].map(({ path }) => path))
    : null,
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
  const settled = computed(
    () =>
      new Map<string, Settled>([
        ...allDiffThreads.value.map(thread => [thread.key, settledOf({ kind: 'thread', thread })] as const),
        ...allDiffItems.value.map(placed => [placed.key, settledOf({ kind: 'agent', placed })] as const),
      ]),
  )
  watch(settled, now => {
    foldChoices.value = withoutStaleChoices(foldChoices.value, now)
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

/** The file's items. Unlike a thread, one is followed to Local's lines too, also in a file that differs from GitHub's. */
export const itemsShownFor = (path: string): DiffItem[] => diffItems.value.filter(item => item.path === path)

/**
 * The files an item is marked to show in, and those it has a card in, as a file may have been renamed since. So its panel
 * stays, with what's typed there, while its card is hidden, gone or still being looked for.
 */
export function itemPaths(prKey: string, itemKey: string): string[] {
  const reported = useReports().itemOf(prKey, itemKey)
  if (!reported) return []

  const marked = shownReferences([reported]).map(({ reference }) => reference.path)
  const placed = allDiffItems.value.filter(({ item }) => item === reported).map(({ path }) => path)
  return [...new Set([...marked, ...placed])]
}

/** The file's threads Local can't place, for pointing to Remote. */
export function hiddenThreadCount(path: string): number {
  if (source.value !== 'local') return 0
  return diffThreads.value.filter(t => t.path === path).length - threadsShownFor(path).length
}
