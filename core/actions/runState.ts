import type { NotificationContent, NotificationSettings } from '../domain/notifications'
import { isUnread, type ActionRun, type RunEnd } from './run'

/** What a program says about itself while it runs. It isn't stored. */
export interface RunState {
  phase: 'working' | 'blocked' | 'done' | 'idle'
  message: string | null
}

export type RunStatus = 'running' | 'needs_you' | 'idle' | RunEnd['status']

const PHASES: RunState['phase'][] = ['working', 'blocked', 'done', 'idle']

/** `working` is a run like any other, and a session with nothing to do is idle, whether or not it just finished. */
const PHASE_STATUSES: Record<RunState['phase'], RunStatus> = {
  working: 'running',
  blocked: 'needs_you',
  done: 'idle',
  idle: 'idle',
}

/** The message is base64 of UTF-8. One that can't be read is left out, as the state still counts. */
function decodeMessage(encoded: string | undefined): string | null {
  if (!encoded) return null

  try {
    const bytes = Uint8Array.from(atob(encoded), char => char.charCodeAt(0))
    return new TextDecoder().decode(bytes)
  } catch {
    return null
  }
}

/** What a code says, such as `state=blocked:app=x:msg=…`, or null for a state this doesn't know. */
export function readRunState(code: string): RunState | null {
  const fields = new Map(
    code.split(':').map(field => {
      const [name = '', ...value] = field.split('=')
      // Base64 ends in "=" signs of its own.
      return [name, value.join('=')]
    }),
  )
  const phase = PHASES.find(known => known === fields.get('state'))
  return phase ? { phase, message: decodeMessage(fields.get('msg')) } : null
}

export function runStatus(run: ActionRun, state: RunState | undefined): RunStatus {
  if (run.end) return run.end.status
  return state ? PHASE_STATUSES[state.phase] : 'running'
}

/** Working, or going without saying. */
export const isBusy = (run: ActionRun, state: RunState | undefined): boolean => runStatus(run, state) === 'running'

/** Working or needing the viewer. A session that rests leaves room for another. */
export const isGoing = (run: ActionRun, state: RunState | undefined): boolean =>
  ['running', 'needs_you'].includes(runStatus(run, state))

/** Whether the session has news after this state: it needs the viewer or finished its turn, until they look or it works again. */
export function newsAfter(had: boolean, before: RunState | undefined, now: RunState, watched: boolean): boolean {
  if (watched || now.phase === 'working') return false
  // Resting, or saying the same again, changes nothing.
  if (now.phase === 'idle' || now.phase === before?.phase) return had
  return true
}

/** It ended unseen, or is among the runs with other news: a session's state, or an item that needs the viewer. */
export const hasNews = (run: ActionRun, news: ReadonlySet<string>): boolean => isUnread(run) || news.has(run.id)

/**
 * What to say about a session's new state, or null when there's nothing to say. Needing
 * the viewer is worth telling like a failure, and a finished turn counts as a success.
 */
export function stateNotification(
  run: ActionRun,
  state: RunState,
  prNumber: number,
  runs: NotificationSettings['runs'],
): NotificationContent | null {
  const about = `#${prNumber} ${run.prTitle}`
  const target = { kind: 'run', runId: run.id } as const

  if (state.phase === 'blocked' && runs !== 'never') {
    return { title: `${run.actionName} needs you`, body: state.message ? `${about} · ${state.message}` : about, target }
  }
  if (state.phase === 'done' && runs === 'always') return { title: `✓ ${run.actionName}`, body: about, target }
  return null
}
