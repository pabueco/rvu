import type { Action } from '@core/actions/action'
import type { ActionRun } from '@core/actions/run'
import { finishedRun } from '@core/testing/builders'
import { prs } from './prs'
import { minutesAgo } from './time'

/** The viewer's actions, as Settings › Actions keeps them. */
export const actions: Action[] = [
  {
    id: 'test',
    name: 'Test',
    does: 'command',
    command: 'pnpm test',
    mode: 'background',
    checksOutPr: false,
    repos: null,
  },
  {
    id: 'dev',
    name: 'Dev server',
    does: 'command',
    command: 'pnpm dev',
    mode: 'terminal',
    checksOutPr: false,
    repos: ['acme/web'],
  },
]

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
