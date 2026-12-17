import type { RunAgent } from '../agents/agent'
import type { CodeVersion } from '../agents/references'
import type { Report } from '../agents/reports'
import type { NotificationContent, NotificationSettings } from '../domain/notifications'
import type { ActionMode } from './action'
import type { ItemRef } from './items'

export type RunEnd =
  | { status: 'succeeded'; at: string }
  /** `error` says why it couldn't start, and is null when the command itself failed. */
  | { status: 'failed'; at: string; exitCode: number | null; error: string | null }
  | { status: 'cancelled'; at: string }
  /** The app quit or crashed while it ran, so how it ended is unknown. */
  | { status: 'interrupted'; at: string }

/** One execution of an action on one PR. */
export interface ActionRun {
  id: string
  actionId: string
  /** As it was when it ran, like the command and mode. */
  actionName: string
  /** What was run: for a prompt, the agent's command. */
  command: string
  mode: ActionMode
  prKey: string
  /** For history once the PR is no longer cached. */
  prTitle: string
  /** Where it ran. Null when unknown. */
  folder: string | null
  /** For a prompt. */
  agent: RunAgent | null
  note: string
  items: ItemRef[]
  /** What a prompt in the background reads. Null where the code can change as it runs. */
  code: CodeVersion | null
  /** It started or changed a report, or marked an item done. */
  reported: boolean
  startedAt: string
  /** Null while running. */
  end: RunEnd | null
  readAt: string | null
  /** Hidden from the panel. It stays in the history. */
  dismissed: boolean
}

/** How the process ended, as the host reports it. A signal means there's no exit code. */
export interface RunExit {
  exitCode: number | null
  signal: string | null
}

/** What the host knows about a run it started in this session. */
export interface LiveRun extends RunExit {
  runId: string
  running: boolean
  /** The last state code the program printed, if any. */
  state: string | null
}

export const MAX_RUNS = 200

/** What the viewer starts an action with. */
export interface StartOptions {
  note?: string
  /** Without any, the ones ticked by themselves. */
  items?: ItemRef[]
  /** Starts another even while one is going. */
  fresh?: boolean
}

/** What a run starts from: all of it but what happens as it goes. Where it runs is always known by then. */
export type NewRun = Omit<ActionRun, 'id' | 'reported' | 'startedAt' | 'end' | 'readAt' | 'dismissed'> & {
  folder: string
}

export function startRun(run: NewRun, id: string, at: string): ActionRun {
  return { ...run, id, reported: false, startedAt: at, end: null, readAt: null, dismissed: false }
}

export const isRunning = (run: ActionRun) => run.end === null

export const isUnread = (run: ActionRun) => run.end !== null && run.readAt === null

/** Ctrl+C in the terminal: a shell's code for it, or the signal itself when the program didn't catch it. */
const wasInterrupted = (exit: RunExit) => exit.exitCode === 130 || Boolean(exit.signal?.startsWith('Interrupt'))

/** Nobody reads what a prompt in the background prints, so one that reported nothing yet has said nothing. */
export const owesReport = (run: ActionRun) => run.agent !== null && run.mode === 'background' && !run.reported

/** What an exit means. A run the viewer cancelled ended because they asked, whatever its code. */
export function outcomeOf(run: ActionRun, exit: RunExit, cancelled: boolean, at: string): RunEnd {
  if (cancelled || wasInterrupted(exit)) return { status: 'cancelled', at }
  if (exit.exitCode === 0 && !owesReport(run)) return { status: 'succeeded', at }
  return { status: 'failed', at, exitCode: exit.exitCode, error: null }
}

/** Nothing else fails with an exit code of 0. */
export const endedWithoutReport = (end: RunEnd): boolean => end.status === 'failed' && end.exitCode === 0

/**
 * Ends a run. It's news unless the viewer watched it end, cancelled it, or it was
 * cut off by quitting, none of which they'd need telling about.
 */
export function endRun(run: ActionRun, end: RunEnd, watched: boolean): ActionRun {
  const known = watched || end.status === 'cancelled' || end.status === 'interrupted'
  return { ...run, end, readAt: known ? end.at : null }
}

export const failedToStart = (run: ActionRun, error: string, at: string, watched: boolean): ActionRun =>
  endRun(run, { status: 'failed', at, exitCode: null, error }, watched)

function endTitle(name: string, end: Extract<RunEnd, { status: 'succeeded' | 'failed' }>): string {
  if (end.status === 'succeeded') return `✓ ${name}`
  if (endedWithoutReport(end)) return `✗ ${name} ended without a report`
  return `✗ ${name} failed${end.exitCode === null ? '' : ` (exit ${end.exitCode})`}`
}

/**
 * What to say when a run ends, or null when there's nothing to say: the viewer
 * cancelled it, it's still going, or Settings asks for quiet. Each gets its own,
 * because each answers something the viewer started. It opens the run's report if it has one.
 */
export function runNotification(
  run: ActionRun,
  report: Report | null,
  prNumber: number,
  runs: NotificationSettings['runs'],
): NotificationContent | null {
  const end = run.end
  if (!end || end.status === 'cancelled' || end.status === 'interrupted') return null
  if (runs === 'never' || (runs === 'failures' && end.status === 'succeeded')) return null

  return {
    title: endTitle(run.actionName, end),
    body: `#${prNumber} ${run.prTitle}`,
    target: report
      ? { kind: 'agent', prKey: report.prKey, entry: { kind: 'report', key: report.key } }
      : { kind: 'run', runId: run.id },
  }
}

/**
 * Brings stored runs in line with what the host knows, after a restart or a reload of
 * the page. A run still marked running that the host doesn't know was cut off. One the
 * host saw end gets its real outcome. Returns only the runs that changed.
 */
export function reconcile(runs: ActionRun[], live: LiveRun[], at: string): ActionRun[] {
  const known = new Map(live.map(run => [run.runId, run]))
  return runs.filter(isRunning).flatMap(run => {
    const host = known.get(run.id)
    if (!host) return [endRun(run, { status: 'interrupted', at }, false)]
    if (host.running) return []
    return [endRun(run, outcomeOf(run, host, false, at), false)]
  })
}

/** Finished runs already read are old news, so a new session's panels open without them. */
export const staleRuns = (runs: ActionRun[]): ActionRun[] =>
  runs.filter(run => run.end !== null && run.readAt !== null && !run.dismissed)

/** The ids past the newest `keep`, never a running one. */
export function runsToPrune(runs: ActionRun[], keep = MAX_RUNS): string[] {
  return [...runs]
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(keep)
    .filter(run => !isRunning(run))
    .map(run => run.id)
}
