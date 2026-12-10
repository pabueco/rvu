import type { CheckLine, ChecksStep, Step, StepPart, Steps, StepTone } from '@core/views/prSteps'
import preview from '../../.storybook/preview'
import StepBars from './StepBars.vue'

const full = (tone: StepTone, tooltip: string, outlined?: boolean): Step => ({
  parts: [{ tone, share: 1, outlined }],
  tooltip,
})

const checks = (parts: StepPart[], lines: CheckLine[]): ChecksStep => ({
  parts,
  lines,
  tooltip: lines.map(line => line.text).join('\n'),
})

const failed = (text: string): CheckLine => ({ kind: 'failed', tone: 'failing', text })
const cancelled = (text: string): CheckLine => ({ kind: 'cancelled', tone: 'cancelled', text })
const running = (text: string): CheckLine => ({ kind: 'running', tone: 'running', text })
const passed = (text: string): CheckLine => ({ kind: 'passed', tone: 'passed', text })
const waiting = (text: string): CheckLine => ({ kind: 'waiting', tone: 'waiting', text })
const skipped = (text: string): CheckLine => ({ kind: 'skipped', tone: null, text })

const allPassed = checks([{ tone: 'passed', share: 1 }], [passed('8 passed')])

const approved: Steps = {
  review: full('approved', '@anna: Approved\n@jonas: Approved'),
  checks: allPassed,
  merge: full('ready', 'Nothing in the way of merging'),
}

const changesRequested: Steps = {
  review: {
    parts: [
      { tone: 'changes', share: 0.5 },
      { tone: 'feedback', share: 0.25 },
    ],
    tooltip: '@anna: Changes requested\n@lee: Commented\n@jonas: Requested\n@sam: Requested',
  },
  checks: checks(
    [
      { tone: 'passed', share: 0.375 },
      { tone: 'running', share: 0.625 },
    ],
    [running('5 running'), passed('3 passed')],
  ),
  merge: full('ready', 'Nothing in the way of merging'),
}

const checksFailing: Steps = {
  review: { parts: [{ tone: 'approved', share: 0.5 }], tooltip: '@anna: Approved\n@jonas: Requested' },
  checks: checks(
    [
      { tone: 'failing', share: 0.25 },
      { tone: 'passed', share: 0.75 },
    ],
    [failed('2 failing'), passed('6 passed'), skipped('33 skipped')],
  ),
  merge: full('ready', 'Nothing in the way of merging'),
}

const checksRunning: Steps = {
  review: full('approved', '@anna: Approved'),
  checks: checks(
    [
      { tone: 'cancelled', share: 1 / 12 },
      { tone: 'passed', share: 8 / 12 },
      { tone: 'running', share: 3 / 12 },
    ],
    [cancelled('1 cancelled'), running('3 running'), passed('8 passed'), skipped('37 skipped')],
  ),
  merge: full('ready', 'Nothing in the way of merging'),
}

const everyResult: Steps = {
  review: full('approved', '@anna: Approved'),
  checks: checks(
    [
      { tone: 'failing', share: 0.2 },
      { tone: 'cancelled', share: 0.2 },
      { tone: 'passed', share: 0.2 },
      { tone: 'running', share: 0.2 },
      { tone: 'waiting', share: 0.2 },
    ],
    [failed('1 failing'), cancelled('1 cancelled'), running('1 running'), waiting('1 waiting'), passed('1 passed')],
  ),
  merge: full('ready', 'Nothing in the way of merging'),
}

const oneRunningAmongMany: Steps = {
  review: full('approved', '@anna: Approved'),
  checks: checks(
    [
      { tone: 'passed', share: 40 / 41 },
      { tone: 'running', share: 1 / 41 },
    ],
    [running('1 running'), passed('40 passed')],
  ),
  merge: full('ready', 'Nothing in the way of merging'),
}

const afterBelow: Steps = {
  review: full('approved', '@jonas: Approved'),
  checks: allPassed,
  merge: full('ready', 'Waits for #41 below, which is a draft', true),
}

const conflicts: Steps = {
  review: full('approved', '@anna: Approved'),
  checks: allPassed,
  merge: full('conflicts', 'Conflicts with main'),
}

const stackShares: Steps = {
  review: {
    parts: [
      { tone: 'changes', share: 0.25 },
      { tone: 'approved', share: 0.5 },
    ],
    tooltip: '2 of 4 PRs approved, changes requested on 1',
  },
  checks: checks(
    [
      { tone: 'failing', share: 0.25 },
      { tone: 'passed', share: 0.5 },
    ],
    [failed('1 PR failing'), passed('2 passing'), { kind: null, tone: null, text: '1 without checks' }],
  ),
  merge: {
    parts: [
      { tone: 'conflicts', share: 0.25 },
      { tone: 'ready', share: 0.25, outlined: true },
      { tone: 'ready', share: 0.25 },
    ],
    tooltip: '1 PR has conflicts · 1 waits for PRs below · 1 clear',
  },
}

const meta = preview.meta({ component: StepBars })

export const Approved = meta.story({ args: { steps: approved } })
export const ChangesRequested = meta.story({ args: { steps: changesRequested } })
export const ChecksFailing = meta.story({ args: { steps: checksFailing } })
export const ChecksRunning = meta.story({ args: { steps: checksRunning } })
/** Every kind of result at once, each its own colour. */
export const EveryCheckResult = meta.story({ args: { steps: everyResult } })
/** One running check among many that passed still shows. */
export const OneRunningAmongMany = meta.story({ args: { steps: oneRunningAmongMany } })
export const AfterBelow = meta.story({ args: { steps: afterBelow } })
export const Conflicts = meta.story({ args: { steps: conflicts } })
export const StackShares = meta.story({ args: { steps: stackShares } })
export const Loading = meta.story({ args: { steps: null } })
export const Draft = meta.story({ args: { steps: changesRequested, draft: true } })
