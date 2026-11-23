import { shortAgo } from '../domain/preview'
import type { PrRole } from '../domain/roles'
import { isUnread, runStatus, type ActionRun, type RunStatus } from '../actions/run'
import { filterByRole, roleCounts, type RoleCounts, type RoleFilter } from './roleFilter'

const newestFirst = (a: ActionRun, b: ActionRun) => b.startedAt.localeCompare(a.startedAt)

/** The runs the panel shows for a PR, newest first. */
export const panelRuns = (runs: readonly ActionRun[], prKey: string): ActionRun[] =>
  runs.filter(run => run.prKey === prKey && !run.dismissed).sort(newestFirst)

/** Shaped like a thread for the role filter, which goes by `pr.key`. */
const byPr = (run: ActionRun) => ({ run, pr: { key: run.prKey } })

/** The Actions folder: every run in the history, newest first, by the viewer's role on its PR. */
export const folderRuns = (
  runs: readonly ActionRun[],
  filter: RoleFilter,
  roleOf: (prKey: string) => PrRole,
): ActionRun[] => filterByRole([...runs].sort(newestFirst).map(byPr), filter, roleOf).map(entry => entry.run)

/** Counted before filtering, so each tab says what it would show. */
export const runRoleCounts = (runs: readonly ActionRun[], roleOf: (prKey: string) => PrRole): RoleCounts =>
  roleCounts(runs.map(byPr), roleOf)

/** The number in a PR key, "owner/name#123", for a run whose PR is no longer cached. */
export const prNumberOf = (prKey: string) => Number(prKey.slice(prKey.lastIndexOf('#') + 1))

export interface RunCardModel {
  status: RunStatus
  name: string
  /** What the status icon can't say, such as the exit code. */
  detail: string | null
  /** How long it's been running, or how long ago it ended. */
  time: string
  unread: boolean
}

/** "0:42", or "1:02:03" past an hour, as a terminal's clock reads. */
export function formatElapsed(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  const pad = (n: number) => String(n).padStart(2, '0')
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}

function detailOf(run: ActionRun): string | null {
  const end = run.end
  if (end?.status !== 'failed') return null
  if (end.error) return 'couldn’t start'
  return end.exitCode === null ? 'killed' : `exit ${end.exitCode}`
}

export function runCard(run: ActionRun, now: number): RunCardModel {
  return {
    status: runStatus(run),
    name: run.actionName,
    detail: detailOf(run),
    time: run.end ? shortAgo(run.end.at, now) : formatElapsed(now - new Date(run.startedAt).getTime()),
    unread: isUnread(run),
  }
}

export const STATUS_LABELS: Record<RunStatus, string> = {
  running: 'Running',
  succeeded: 'Succeeded',
  failed: 'Failed',
  cancelled: 'Cancelled',
  interrupted: 'Interrupted',
}
