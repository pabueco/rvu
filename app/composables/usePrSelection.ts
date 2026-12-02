import {
  bulkLabelAdds,
  bulkReviewRequests,
  bulkStateChanges,
  keysBetween,
  type BulkPrState,
} from '@core/domain/bulkEdit'
import type { PullRequest } from '@core/domain/types'
import { withLabels, withPrState, withReviewRequests } from '@core/domain/unconfirmed'
import { plural } from '@core/domain/words'
import { nowIso } from '~/lib/time'
import { useStacks } from './useStacks'
import { useWorkspace } from './useWorkspace'
import { services, whenReady } from './workspace/services'
import { sendChange, type Change } from './workspace/unconfirmed'

const selecting = ref(false)
const selectedKeys = shallowRef(new Set<string>())
/** The PR clicked last, where a shift+click's range starts. */
let anchor: string | null = null

/** Taken when the composable is set up, as `useToast` only works there. */
type Toast = ReturnType<typeof useToast>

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

/**
 * Shows every plan's change at once and sends them together. Once all have settled,
 * says how it went, or what failed.
 */
async function run<T extends { pr: PullRequest }>(
  toast: Toast,
  plans: T[],
  change: (plan: T) => Change,
  done: (count: string) => string,
  note?: string,
) {
  if (!plans.length) {
    toast.add({ title: 'Nothing to change', description: note })
    return
  }

  const results = await Promise.all(plans.map(plan => sendChange(change(plan), { quiet: true })))
  const failures = results.flatMap((result, i) => (result.ok ? [] : [`#${plans[i]!.pr.number}: ${result.error}`]))

  if (failures.length)
    toast.add({
      title: `${failures.length} of ${plural(plans.length, 'PR')} couldn’t be changed`,
      description: failures.join('\n'),
      color: 'error',
    })
  else toast.add({ title: done(plural(plans.length, 'PR')), description: note })
}

const STATE_DONE: Record<BulkPrState, (count: string) => string> = {
  open: count => `Marked ${count} ready for review`,
  draft: count => `Converted ${count} to drafts`,
}

async function setState(toast: Toast, target: BulkPrState) {
  const { viewer } = useWorkspace()
  if (!viewer.value) return
  const { plans, notYours } = bulkStateChanges(
    selected.value.map(m => m.pr),
    target,
    viewer.value,
  )
  const note = notYours ? `Left out ${plural(notYours, 'PR')} that aren’t yours.` : undefined
  await run(
    toast,
    plans,
    ({ pr, changes }) => ({
      prKey: pr.key,
      apply: snapshot => withPrState(snapshot, changes),
      send: async () => {
        for (const change of changes) await services().host.changePrState(pr.nodeId, change)
      },
      failureTitle: message => `Couldn’t change the PR’s state: ${message}`,
    }),
    STATE_DONE[target],
    note,
  )
}

async function requestReviewers(toast: Toast, logins: string[]) {
  if (!logins.length) return
  const { snapshots, viewer } = useWorkspace()
  if (!viewer.value) return
  const by = viewer.value.login
  const at = nowIso()
  const plans = bulkReviewRequests(
    selected.value.flatMap(m => snapshots.value.get(m.pr.key) ?? []),
    logins,
  )
  await run(
    toast,
    plans,
    ({ pr, logins }) => ({
      prKey: pr.key,
      apply: snapshot => withReviewRequests(snapshot, { added: logins, removed: [], by, at }),
      send: () => services().host.requestReviewers(pr.repo, pr.number, logins),
      failureTitle: message => `Couldn’t ask for review: ${message}`,
    }),
    count => `Asked for review on ${count}`,
  )
}

async function addLabels(toast: Toast, labelIds: string[]) {
  if (!labelIds.length) return
  const { repoLabels } = useWorkspace()
  const plans = bulkLabelAdds(
    selected.value.map(m => m.pr),
    labelIds,
  )
  await run(
    toast,
    plans,
    ({ pr, labelIds }) => {
      // An id that isn't found yet only shows once the PR is read again.
      const known = [...(repoLabels.value[pr.repo] ?? []), ...pr.labels]
      const added = labelIds.flatMap(id => known.find(label => label.id === id) ?? [])

      return {
        prKey: pr.key,
        apply: snapshot => withLabels(snapshot, added, []),
        send: () => services().host.addLabels(pr.nodeId, labelIds),
        failureTitle: message => `Couldn’t add the labels: ${message}`,
      }
    },
    count => `Added labels to ${count}`,
  )
}

let initialized = false

function init() {
  if (initialized) return
  initialized = true
  whenReady(() => {
    watch(screen, () => setSelecting(false))
  })
}

/** Selecting PRs on the Stack tab or the Overview, and changing them together. */
export function usePrSelection() {
  init()
  const toast = useToast()

  return {
    canSelect: computed(() => screen.value !== null),
    selecting: readonly(selecting),
    selectedKeys: readonly(selectedKeys),
    selected,
    setSelecting,
    toggle,
    selectOnly,
    setState: (target: BulkPrState) => setState(toast, target),
    requestReviewers: (logins: string[]) => requestReviewers(toast, logins),
    addLabels: (labelIds: string[]) => addLabels(toast, labelIds),
  }
}
