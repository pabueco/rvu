import type { Action } from '@core/actions/action'
import type { StartOptions } from '@core/actions/run'
import { isGoing, runStatus, type RunStatus } from '@core/actions/runState'
import type { PullRequest } from '@core/domain/types'
import { useActionRuns } from './useActionRuns'
import { useWorktrees } from './useWorktrees'
import { whenReady } from './workspace/services'

/** An action whose PR is being checked out, with what it starts with then. */
interface WaitingAction {
  pr: PullRequest
  action: Action
  options: StartOptions
  /** The run that checks it out. */
  runId: string
  /** Where that ends up, as in `Checkout`. */
  folder: string | null
}

/** One per action and PR. Not stored, so quitting or reloading the page forgets them. */
let waiting: readonly WaitingAction[] = []

export const startKey = (action: Action, pr: PullRequest) => `${pr.key} ${action.id}`

function stopWaiting(key: string) {
  waiting = waiting.filter(({ action, pr }) => startKey(action, pr) !== key)
}

/** Forgets the actions that are waiting. */
export function resetWaitingActions() {
  waiting = []
}

let initialized = false

/** Actions that start, in the folder their PR was checked out in, once the run that checks it out is done. */
export function useWaitingActions(
  startIn: (folder: string, action: Action, pr: PullRequest, options: StartOptions) => Promise<unknown>,
) {
  const { runs, states } = useActionRuns()
  const { checkedOutIn } = useWorktrees()
  const toast = useToast()

  /** Where the PR is by now. Null after a checkout that didn't work, whatever it left behind. */
  async function checkedOutAfter(status: RunStatus, { pr, folder }: WaitingAction): Promise<string | null> {
    if (status === 'succeeded') return folder ?? checkedOutIn(pr)
    return status === 'idle' ? checkedOutIn(pr) : null
  }

  /** Starts the action once its PR is checked out, or says that it won't be. Until then it keeps waiting. */
  async function startAfterCheckout(one: WaitingAction) {
    const { action, pr, options } = one
    const run = runs.value.find(({ id }) => id === one.runId)
    const state = states.value.get(one.runId)
    if (!run || isGoing(run, state)) return

    const status = runStatus(run, state)
    const folder = await checkedOutAfter(status, one)
    // An agent can rest before it's done, as when it only just opened.
    if (!folder && status === 'idle') return

    // Another look may have settled it while the folder was looked up.
    if (!waiting.includes(one)) return
    stopWaiting(startKey(action, pr))

    if (folder) await startIn(folder, action, pr, options)
    else toast.add({ title: `${action.name} didn’t start: #${pr.number} isn’t checked out.`, color: 'error' })
  }

  /** Asked for again, the action still waits once. The run may have ended by now, as when it couldn't start. */
  async function waitFor(one: WaitingAction) {
    stopWaiting(startKey(one.action, one.pr))
    waiting = [...waiting, one]
    await startAfterCheckout(one)
  }

  // Looks at the waiting actions whenever their checkouts may have changed.
  if (!initialized) {
    initialized = true
    whenReady(
      () =>
        void watch([runs, states], () => {
          for (const one of waiting) void startAfterCheckout(one)
        }),
    )
  }

  return { waitFor, stopWaiting }
}
