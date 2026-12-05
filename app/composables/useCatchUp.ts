import { computed, effectScope, shallowRef, watch } from 'vue'
import type { FileChange } from '@core/domain/prFiles'
import { latestReview } from '@core/domain/startingPoint'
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
  key: string
  /** The steps listed so far, which stay listed once answered, so they show as checked. */
  listed: StepId[]
  /** The steps shown, for the hollow "Read" mark. */
  visited: ReadonlySet<string>
  /** The step moved to. */
  current: string | null
}

const session = shallowRef<Session | null>(null)
/** The tab Catch up was started from, which leaving goes back to. */
let cameFrom: PrTab = 'conversation'

const NONE_VISITED: ReadonlySet<string> = new Set()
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

  /** Another PR's or starting head's session counts as none. */
  const ownSession = computed(() => (session.value?.key === sessionKey.value ? session.value : null))

  const waiting = computed(() => workspace.currentGroups.value.find(group => group.key === 'needs_you')?.threads ?? [])

  // Until the summary answers, only the waiting threads are known, which isn't All changes.
  const changes = computed(() => (point.value.kind === 'all' ? null : (summaryChanges.value ?? LOADING)))

  /** GitHub's files of the PR on screen, once they're in for its head. */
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
      kept: ownSession.value?.listed ?? [],
    })
  })

  const current = computed(() => {
    const list = steps.value
    const movedTo = ownSession.value?.current

    return list.find(step => step.key === movedTo) ?? list.find(step => !isChecked(step)) ?? list.at(-1) ?? null
  })

  const visited = computed(() => ownSession.value?.visited ?? NONE_VISITED)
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
  function updateSession(change: Partial<Omit<Session, 'key'>>) {
    const key = sessionKey.value
    if (!key) return

    const base = ownSession.value ?? { key, listed: [], visited: NONE_VISITED, current: null }
    session.value = { ...base, ...change }
  }

  function go(key: string) {
    updateSession({ current: key })
  }

  function start(group?: Exclude<CatchUpGroup, 'then'>) {
    if (prTab.value !== 'catch_up') cameFrom = prTab.value

    const inGroup = group ? steps.value.filter(step => step.group === group) : steps.value
    const first = inGroup.find(step => !isChecked(step)) ?? inGroup[0]
    updateSession({ current: first?.key ?? null })
    prTab.value = 'catch_up'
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
    prTab.value = cameFrom
  }

  // A step listed once stays listed for the session, so answering it checks it instead of dropping it.
  watch(steps, list => {
    if (joinedKeys(list) === joinedKeys(ownSession.value?.listed ?? [])) return

    updateSession({ listed: list.map(({ key, group }) => ({ key, group })) })
  })

  // Coming into view is reading it, as opening a thread anywhere is. The step on screen is pinned too, as
  // after a restart, going back or a new starting point it's only the first unchecked one, and answering
  // it would move the viewer on.
  watch(
    () => (shown.value ? current.value?.key : null),
    key => {
      if (!key) return

      if (ownSession.value?.current !== key) updateSession({ current: key })
      if (!visited.value.has(key)) updateSession({ visited: new Set(visited.value).add(key) })
      const view = currentThread.value
      if (view?.unread) void workspace.markRead(view)
    },
    { immediate: true },
  )

  return {
    shown,
    steps,
    current,
    visited,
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

/** For stories: forgets the session. */
export function resetCatchUp() {
  session.value = null
  cameFrom = 'conversation'
}
