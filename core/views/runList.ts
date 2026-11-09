import { shortAgo } from '../domain/preview'
import { isUnread, runStatus, type ActionRun, type RunStatus } from '../actions/run'

const newestFirst = (a: ActionRun, b: ActionRun) => b.startedAt.localeCompare(a.startedAt)

/** The runs the panel shows for a PR, newest first. */
export const panelRuns = (runs: readonly ActionRun[], prKey: string): ActionRun[] =>
  runs.filter(run => run.prKey === prKey && !run.dismissed).sort(newestFirst)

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
