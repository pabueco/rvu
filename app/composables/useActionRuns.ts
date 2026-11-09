import type { Action } from '@core/actions/action'
import { services, whenReady } from './useWorkspace'

const ACTIONS_SETTING = 'actions'

const actions = shallowRef<Action[]>([])

async function setActions(next: Action[]) {
  actions.value = next
  await services().store.setSetting(ACTIONS_SETTING, next)
}

async function load() {
  actions.value = await services().store.getSetting<Action[]>(ACTIONS_SETTING) ?? []
}

let initialized = false

/** PR actions: what the viewer defined, and their runs. Reads the workspace, which never reads this. */
export function useActionRuns() {
  if (!initialized) {
    initialized = true
    whenReady(load)
  }
  return { actions, setActions }
}
