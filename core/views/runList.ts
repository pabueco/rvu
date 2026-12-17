import { shortAgo } from '../domain/preview'
import type { PrRole } from '../domain/roles'
import { plural } from '../domain/words'
import { endedSilently, type ActionRun } from '../actions/run'
import { runStatus, type RunState, type RunStatus } from '../actions/runState'
import type { Report } from '../agents/reports'
import { filterByRole, roleCounts, type RoleCounts, type RoleFilter } from './roleFilter'

const newestFirst = (a: ActionRun, b: ActionRun) => b.startedAt.localeCompare(a.startedAt)

/** The runs the panel shows for a PR, newest first. */
export const panelRuns = (runs: readonly ActionRun[], prKey: string): ActionRun[] =>
  runs.filter(run => run.prKey === prKey && !run.dismissed).sort(newestFirst)

/** Shaped like a thread for the role filter, which goes by `pr.key`. */
const byPr = (runs: readonly ActionRun[]) => runs.map(run => ({ run, pr: { key: run.prKey } }))

/** The Actions folder: every run in the history, newest first, by the viewer's role on its PR. */
export const folderRuns = (
  runs: readonly ActionRun[],
  filter: RoleFilter,
  roleOf: (prKey: string) => PrRole,
): ActionRun[] => filterByRole(byPr([...runs].sort(newestFirst)), filter, roleOf).map(({ run }) => run)

/** Counted before filtering, so each tab says what it would show. */
export const runRoleCounts = (runs: readonly ActionRun[], roleOf: (prKey: string) => PrRole): RoleCounts =>
  roleCounts(byPr(runs), roleOf)

/** The number in a PR key, "owner/name#123", which works for a PR that's no longer cached. */
export const prNumberOf = (prKey: string) => Number(prKey.slice(prKey.lastIndexOf('#') + 1))

export interface RunCardModel {
  status: RunStatus
  name: string
  /** What the status icon can't say, such as the exit code. */
  detail: string | null
  /** What a session says it's about, such as what it needs the viewer for. */
  message: string | null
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

function detailOf(run: ActionRun, report: Report | null): string | null {
  if (endedSilently(run, report)) return 'no report'

  const end = run.end
  if (end?.status !== 'failed') return null
  if (end.error) return 'couldn’t start'
  return end.exitCode === null ? 'killed' : `exit ${end.exitCode}`
}

const timeOf = (startedAt: string, endedAt: string | null, now: number) =>
  endedAt ? shortAgo(endedAt, now) : formatElapsed(now - new Date(startedAt).getTime())

export function runCard(
  run: ActionRun,
  state: RunState | undefined,
  report: Report | null,
  hasNews: boolean,
  now: number,
): RunCardModel {
  return {
    status: runStatus(run, state),
    name: run.actionName,
    detail: detailOf(run, report),
    message: state?.message ?? null,
    time: timeOf(run.startedAt, run.end?.at ?? null, now),
    unread: hasNews,
  }
}

/** "Claude Code · 3 items · note": the agent and what it got. Null for a command. */
export function sessionLine({ agent, items, note }: Pick<ActionRun, 'agent' | 'items' | 'note'>): string | null {
  if (!agent) return null

  return [agent.name, ...(items.length ? [plural(items.length, 'item')] : []), ...(note ? ['note'] : [])].join(' · ')
}

/** "Failed · exit 1", for a run's header, which has room for what its card only hints at. */
export function statusText(run: ActionRun, state: RunState | undefined, report: Report | null): string {
  const label = STATUS_LABELS[runStatus(run, state)]
  const detail = detailOf(run, report)
  return detail ? `${label} · ${detail}` : label
}

export const STATUS_LABELS: Record<RunStatus, string> = {
  running: 'Running',
  needs_you: 'Needs you',
  idle: 'Idle',
  succeeded: 'Succeeded',
  failed: 'Failed',
  cancelled: 'Cancelled',
  interrupted: 'Interrupted',
}
