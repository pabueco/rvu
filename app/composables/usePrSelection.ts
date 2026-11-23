import { bulkReviewRequests, bulkStateChanges, keysBetween, type BulkPrState } from '@core/domain/bulkEdit'
import type { PullRequest } from '@core/domain/types'
import { useStacks } from './useStacks'
import { services, useWorkspace } from './useWorkspace'

const selecting = ref(false)
const selectedKeys = shallowRef(new Set<string>())
const busy = ref(false)
/** The PR clicked last, where a shift+click's range starts. */
let anchor: string | null = null

/** The Stack tab of one stack, or the Overview: where PRs can be selected, and leaving it ends selecting. */
const screen = computed(() => {
  const { selection, currentStack } = useWorkspace()
  if (useStacks().shown.value) return `stack:${currentStack.value?.key}`
  return selection.value.kind === 'overview' ? 'overview' : null
})

/** Only PRs still on screen count, so one that merged or was filtered out drops out. */
const selected = computed(() => useStacks().visiblePrs.value.filter(m => selectedKeys.value.has(m.pr.key)))

function setSelecting(on: boolean) {
  selecting.value = on
  if (!on) selectOnly([])
}

/**
 * Selects the PR, or clears it if it's selected. With the shown rows' keys, as for a
 * shift+click, every row from the last one clicked to this one goes the same way.
 */
function toggle(prKey: string, rangeOver?: string[]) {
  const on = !selectedKeys.value.has(prKey)
  const keys = rangeOver && anchor ? keysBetween(rangeOver, anchor, prKey) : [prKey]
  const next = new Set(selectedKeys.value)
  for (const key of keys) {
    if (on) next.add(key)
    else next.delete(key)
  }
  selectedKeys.value = next
  anchor = prKey
}

/** Selects exactly these, as all of the rows shown, or none. */
function selectOnly(prKeys: string[]) {
  selectedKeys.value = new Set(prKeys)
  anchor = null
}

const message = (e: unknown) => (e instanceof Error ? e.message : String(e))
const prs = (count: number) => `${count} PR${count === 1 ? '' : 's'}`

/**
 * Runs each plan, then reads every PR it was for again, also after a failure, since
 * one step of several may have gone through. Says how it went, or what failed.
 */
async function run<T extends { pr: PullRequest }>(
  plans: T[],
  step: (plan: T) => Promise<void>,
  done: (count: string) => string,
  note?: string,
) {
  const toast = useToast()
  if (!plans.length) {
    toast.add({ title: 'Nothing to change', description: note })
    return
  }
  busy.value = true
  const failures: string[] = []
  try {
    for (const plan of plans) {
      try {
        await step(plan)
      } catch (e) {
        failures.push(`#${plan.pr.number}: ${message(e)}`)
      }
    }
    const byRepo = new Map<string, string[]>()
    for (const { pr } of plans) byRepo.set(pr.repo, [...(byRepo.get(pr.repo) ?? []), pr.key])
    const { engine } = services()
    await Promise.all([...byRepo].map(([repo, keys]) => engine.refreshMany(repo, keys).catch(() => null)))
  } finally {
    busy.value = false
  }
  if (failures.length)
    toast.add({
      title: `${failures.length} of ${prs(plans.length)} couldn’t be changed`,
      description: failures.join('\n'),
      color: 'error',
    })
  else toast.add({ title: done(prs(plans.length)), description: note })
}

const STATE_DONE: Record<BulkPrState, (count: string) => string> = {
  open: count => `Marked ${count} ready for review`,
  draft: count => `Converted ${count} to drafts`,
}

async function setState(target: BulkPrState) {
  const { viewer } = useWorkspace()
  if (!viewer.value) return
  const { host } = services()
  const { plans, notYours } = bulkStateChanges(
    selected.value.map(m => m.pr),
    target,
    viewer.value,
  )
  const note = notYours ? `Left out ${prs(notYours)} that aren’t yours.` : undefined
  await run(
    plans,
    async ({ pr, changes }) => {
      for (const change of changes) await host.changePrState(pr.nodeId, change)
    },
    STATE_DONE[target],
    note,
  )
}

async function requestReviewers(logins: string[]) {
  if (!logins.length) return
  const { snapshots } = useWorkspace()
  const { host } = services()
  const plans = bulkReviewRequests(
    selected.value.flatMap(m => snapshots.value.get(m.pr.key) ?? []),
    logins,
  )
  await run(
    plans,
    ({ pr, logins }) => host.requestReviewers(pr.repo, pr.number, logins),
    count => `Asked for review on ${count}`,
  )
}

let initialized = false

function init() {
  initialized = true
  watch(screen, () => setSelecting(false))
}

/** Selecting PRs on the Stack tab or the Overview, and changing them together. */
export function usePrSelection() {
  if (!initialized) init()
  return {
    canSelect: computed(() => screen.value !== null),
    selecting: readonly(selecting),
    selectedKeys: readonly(selectedKeys),
    selected,
    busy: readonly(busy),
    setSelecting,
    toggle,
    selectOnly,
    setState,
    requestReviewers,
  }
}
