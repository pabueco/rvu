import { computed, effectScope, readonly, shallowRef, watch } from 'vue'
import type { FileChange } from '@core/domain/prFiles'
import { latestReview } from '@core/domain/startingPoint'
import { messageToOpenAt } from '@core/domain/threadView'
import type { PullRequest } from '@core/domain/types'
import {
  catchUpSteps,
  isChecked,
  uncheckedCount,
  type CatchUpGroup,
  type CatchUpInput,
  type CatchUpStep,
  type StepId,
} from '@core/views/catchUp'
import { nextMatching, stepItem } from '@core/views/navigation'
import type { PrTab } from '@core/views/selection'
import type { ChangesState } from '@core/views/summaryCard'
import { usePrFiles } from './usePrFiles'
import { summaryChanges, summarySeenPaths } from './usePrSummary'
import { useStartingPoint } from './useStartingPoint'
import { useWorkspace } from './useWorkspace'

/** One PR's Catch up, from one starting head. Nothing in it is saved: what's checked is worked out. */
interface Session {
  /** The steps listed so far, which stay listed once answered, so they show as checked. */
  listed: StepId[]
  /** The steps shown, for the hollow "Read" mark. */
  visited: ReadonlySet<string>
  /** The step moved to. */
  current: string | null
  /** The tab Catch up was started from, which leaving goes back to. */
  cameFrom: PrTab
}

const NEW_SESSION: Session = { listed: [], visited: new Set(), current: null, cameFrom: 'conversation' }

/**
 * By PR and starting head, so looking at another PR and going back finds Catch up as it was left. Replaced,
 * not changed, for the shallow ref to notice.
 */
const sessions = shallowRef<ReadonlyMap<string, Session>>(new Map())

// One object, so a summary that's still comparing doesn't read as a new value.
const LOADING: ChangesState = { kind: 'loading' }

const keyOf = (step: { key: string }) => step.key
const joinedKeys = (steps: readonly { key: string }[]) => steps.map(keyOf).join('\n')

/** Someone else's open PR ends on the review, the viewer's own on handing back, and a closed one on neither. */
function endOf(pr: PullRequest, own: boolean): CatchUpInput['end'] {
  if (pr.status !== 'open') return null

  return own ? 'handoff' : 'review'
}

function createCatchUp() {
  const workspace = useWorkspace()
  const { selection, prTab, currentPr, currentSnapshot, viewer, findThread } = workspace
  const { point } = useStartingPoint()
  const { state: prFiles } = usePrFiles()

  const shown = computed(() => selection.value.kind === 'pr' && prTab.value === 'catch_up')

  /** The PR on its own page and the head Catch up starts from. Null elsewhere. */
  const sessionKey = computed(() => {
    const pr = currentPr.value
    if (selection.value.kind !== 'pr' || !pr) return null

    const from = point.value
    return `${pr.key}@${from.kind === 'all' ? 'all' : from.head}`
  })

  const session = computed(() => (sessionKey.value ? sessions.value.get(sessionKey.value) : undefined))

  const waiting = computed(() => workspace.currentGroups.value.find(group => group.key === 'needs_you')?.threads ?? [])

  // Read, not started: the summary compares and reads the seen marks once whatever shows it calls
  // `usePrSummary()`, as Catch up's page does. Until it answers, only the waiting threads are known, which
  // isn't All changes.
  const changes = computed(() => (point.value.kind === 'all' ? null : (summaryChanges.value ?? LOADING)))

  /** GitHub's files of the PR on screen, once they're in for its head. The file steps show these. */
  const remoteFiles = computed<FileChange[] | null>(() => {
    const pr = currentPr.value
    const files = prFiles.value
    if (!pr || files?.prKey !== pr.key || files.headOid !== pr.headOid) return null

    return files.remote.status === 'ready' ? files.remote.value : null
  })

  const steps = computed<CatchUpStep[]>(() => {
    const s = currentSnapshot.value
    const who = viewer.value
    if (!sessionKey.value || !s || !who) return []

    return catchUpSteps({
      viewer: who.login,
      end: endOf(s.pr, workspace.ownsCurrentPr.value),
      reviewedHead: latestReview(s, who)?.commit === s.pr.headOid,
      waiting: waiting.value,
      counted: workspace.currentCountedThreads.value,
      threads: workspace.threads.value.filter(view => view.pr.key === s.pr.key),
      changes: changes.value,
      paths: remoteFiles.value?.map(file => file.path) ?? null,
      seenPaths: summarySeenPaths.value,
      kept: session.value?.listed ?? [],
    })
  })

  /**
   * Whether every step that qualifies is listed: until git has compared, only the waiting ones are, and on
   * All changes the files come with GitHub's list.
   */
  const complete = computed(() => {
    const compared = changes.value
    if (compared?.kind === 'loading') return false

    const allChanges = compared === null || compared.kind === 'gone'
    return !allChanges || remoteFiles.value !== null
  })

  const current = computed(() => {
    const list = steps.value
    const movedTo = session.value?.current

    return list.find(step => step.key === movedTo) ?? list.find(step => !isChecked(step)) ?? list.at(-1) ?? null
  })

  const visited = computed(() => session.value?.visited ?? NEW_SESSION.visited)
  /** Where the thread step on screen opened, as `openedAt` is for the PR's open thread. A new object each time. */
  const openedAt = shallowRef<{ messageId: string | null }>({ messageId: null })
  const unchecked = computed(() => uncheckedCount(steps.value))

  const currentThread = computed(() => {
    const step = current.value
    return step?.kind === 'thread' ? findThread(step.threadKey) : null
  })

  const currentFile = computed(() => {
    const step = current.value
    if (step?.kind !== 'file') return null

    return remoteFiles.value?.find(file => file.path === step.path) ?? null
  })

  /** Changes the session of the PR on screen, starting it if there's none. */
  function updateSession(change: Partial<Session>) {
    const key = sessionKey.value
    if (!key) return

    const next = { ...(session.value ?? NEW_SESSION), ...change }
    sessions.value = new Map(sessions.value).set(key, next)
  }

  function go(key: string) {
    updateSession({ current: key })
  }

  /** While git still compares, no step is picked: the first unchecked one is current until the pin below. */
  function start(group?: Exclude<CatchUpGroup, 'then'>) {
    const cameFrom = prTab.value === 'catch_up' ? (session.value?.cameFrom ?? NEW_SESSION.cameFrom) : prTab.value
    updateSession({ current: complete.value ? firstToGoThrough(group) : null, cameFrom })
    prTab.value = 'catch_up'
  }

  function firstToGoThrough(group?: Exclude<CatchUpGroup, 'then'>): string | null {
    const inGroup = group ? steps.value.filter(step => step.group === group) : steps.value
    return (inGroup.find(step => !isChecked(step)) ?? inGroup[0])?.key ?? null
  }

  function step(direction: 1 | -1) {
    const currentKey = current.value?.key ?? null
    const next = stepItem({ items: steps.value, keyOf, currentKey, lastIndex: 0 }, direction)
    if (next) go(next.key)
  }

  function nextUnchecked() {
    const next = nextMatching(steps.value, keyOf, current.value?.key ?? null, step => !isChecked(step))
    if (next) go(next.key)
  }

  function leave() {
    prTab.value = session.value?.cameFrom ?? NEW_SESSION.cameFrom
  }

  // A step listed once stays listed for the session, so answering it checks it instead of dropping it. Only
  // while shown, so a PR only looked at gets no session.
  watch(
    () => (shown.value ? steps.value : null),
    list => {
      if (!list || joinedKeys(list) === joinedKeys(session.value?.listed ?? [])) return

      updateSession({ listed: list.map(({ key, group }) => ({ key, group })) })
    },
    { immediate: true },
  )

  // Coming into view is reading it, as opening a thread anywhere is, and a thread opens where reading picks up.
  watch(
    () => (shown.value ? current.value?.key : null),
    key => {
      if (!key) return

      if (!visited.value.has(key)) updateSession({ visited: new Set(visited.value).add(key) })
      const view = currentThread.value
      if (!view) return

      // Before marking it read, which is what says where reading picks up.
      openedAt.value = { messageId: messageToOpenAt(view) }
      if (view.unread) void workspace.markRead(view)
    },
    { immediate: true },
  )

  // The step on screen is pinned once the list is complete, as after a restart, going back or a new starting
  // point it's only the first unchecked one, and answering it would move the viewer on. Not before: the steps
  // still to come may come first.
  watch(
    () => (shown.value && complete.value ? current.value?.key : null),
    key => {
      if (key && session.value?.current !== key) updateSession({ current: key })
    },
    { immediate: true },
  )

  return {
    shown,
    steps,
    current,
    visited,
    openedAt: readonly(openedAt),
    unchecked,
    currentThread,
    currentFile,
    remoteFiles,
    start,
    go,
    step,
    nextUnchecked,
    leave,
  }
}

let catchUp: ReturnType<typeof createCatchUp> | null = null

/**
 * Catch up on the PR on screen: its steps, the one on screen, and moving between them.
 * Moving never changes anything but the read mark of the thread it shows.
 */
export function useCatchUp() {
  // For the app's life, not the first caller's.
  catchUp ??= effectScope(true).run(createCatchUp) ?? null
  if (!catchUp) throw new Error('Catch up’s scope stopped before it started.')

  return catchUp
}

/** For stories: forgets the sessions. */
export function resetCatchUp() {
  sessions.value = new Map()
}
