import { isRunning, type ActionRun } from '@core/actions/run'
import { services } from './services'

// On its own, as the run panel shows the runs and `useActionRuns` needs to know which of them it shows.

/** Every run in the history, newest first. */
export const runs = shallowRef<ActionRun[]>([])

export function apply(changed: ActionRun[]) {
  const byId = new Map(runs.value.map(run => [run.id, run]))
  for (const run of changed) byId.set(run.id, run)
  runs.value = [...byId.values()].sort((a, b) => b.startedAt.localeCompare(a.startedAt))
}

export async function save(changed: ActionRun[]) {
  if (!changed.length) return
  apply(changed)
  await services().store.saveRuns(changed)
}

export const findRun = (id: string | null) => runs.value.find(run => run.id === id) ?? null

/** The run that's going in an agent's session. */
export const openRunOf = (sessionId: string) =>
  runs.value.find(run => isRunning(run) && run.agent?.sessionId === sessionId) ?? null

/** Changes the run as it is at that moment, which may have ended since it was read. */
export async function changeRun(id: string, edit: (run: ActionRun) => ActionRun) {
  const run = findRun(id)
  if (run) await save([edit(run)])
}
