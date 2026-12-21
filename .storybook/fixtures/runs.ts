import { TERMINAL_ACTION, type Action } from '@core/actions/action'
import type { ActionRun } from '@core/actions/run'
import type { RunState } from '@core/actions/runState'
import { commandAction, finishedRun, promptAction } from '@core/testing/builders'
import { agents } from './agents'
import { prs } from './prs'
import { minutesAgo } from './time'

/** The viewer's actions, as Settings › Actions keeps them. */
export const actions: Action[] = [
  commandAction(),
  commandAction({ id: 'dev', name: 'Dev server', command: 'pnpm dev', mode: 'terminal', repos: ['acme/web'] }),
  promptAction(),
]

const reading = (id: string, name: string, takesItems = false) =>
  promptAction({ id, name, prompt: `Run ${name}`, takesItems, mode: 'background' })

/** What Inspect starts from, in Settings › Inspection, and one more to choose. */
export const inspectionFixtures = {
  behavior: reading('behavior', 'Behavior'),
  problems: reading('problems', 'Problems'),
  check: reading('check', 'Check', true),
  skeptic: reading('skeptic', 'Skeptic', true),
}

/** The viewer's own way to check a PR out, next to rvu's two. */
export const checkOutAction: Action = promptAction({
  id: 'free',
  name: 'Check out in free worktree',
  prompt: 'Check the PR out in a worktree nobody uses',
  takesItems: false,
  checksOutPr: true,
})

const onRateLimit = { prKey: prs.rateLimit.key, prTitle: prs.rateLimit.title }

/** Runs on the rate-limit PR: one that passed, one that failed, and one still going. */
export const runs: ActionRun[] = [
  finishedRun('r1', minutesAgo(30), { ...onRateLimit, end: { status: 'succeeded', at: minutesAgo(29) } }),
  finishedRun('r2', minutesAgo(12), {
    ...onRateLimit,
    end: { status: 'failed', at: minutesAgo(11), exitCode: 1, error: null },
    readAt: null,
  }),
  finishedRun('r3', minutesAgo(1), {
    ...onRateLimit,
    actionId: 'dev',
    actionName: 'Dev server',
    command: 'pnpm dev',
    mode: 'terminal',
    end: null,
    readAt: null,
  }),
]

const [agent] = agents

/** An agent's session in a terminal on the same PR, still open. */
export const session: ActionRun = finishedRun('session', minutesAgo(4), {
  ...onRateLimit,
  actionId: 'address',
  actionName: 'Address comments',
  command: agent!.terminalStartCommand!,
  mode: 'terminal',
  agent: { id: agent!.id, name: agent!.name, sessionId: 'session-1' },
  end: null,
  readAt: null,
})

/** A terminal opened on the same PR, still open. */
export const terminalRun: ActionRun = finishedRun('terminal', minutesAgo(2), {
  ...onRateLimit,
  actionId: TERMINAL_ACTION.id,
  actionName: TERMINAL_ACTION.name,
  command: TERMINAL_ACTION.command,
  mode: 'terminal',
  end: null,
  readAt: null,
})

/** What the session says while it waits for a permission. */
export const asksPermission: RunState = { phase: 'blocked', message: 'approve Bash: pnpm test' }
