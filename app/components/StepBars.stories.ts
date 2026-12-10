import type { Step, Steps, StepTone } from '@core/views/prSteps'
import preview from '../../.storybook/preview'
import StepBars from './StepBars.vue'

const full = (tone: StepTone, tooltip: string, outlined?: boolean): Step => ({
  parts: [{ tone, share: 1, outlined }],
  tooltip,
})

const approved: Steps = {
  review: full('approved', '@anna: Approved\n@jonas: Approved'),
  checks: full('passed', '8 passed'),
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
  checks: {
    parts: [
      { tone: 'passed', share: 0.375 },
      { tone: 'running', share: 0.625 },
    ],
    tooltip: '5 running\n3 passed',
  },
  merge: full('ready', 'Nothing in the way of merging'),
}

const checksFailing: Steps = {
  review: { parts: [{ tone: 'approved', share: 0.5 }], tooltip: '@anna: Approved\n@jonas: Requested' },
  checks: {
    parts: [
      { tone: 'failing', share: 0.25 },
      { tone: 'passed', share: 0.75 },
    ],
    tooltip: '2 failing\n6 passed',
  },
  merge: full('ready', 'Nothing in the way of merging'),
}

const checksRunning: Steps = {
  review: full('approved', '@anna: Approved'),
  checks: {
    parts: [
      { tone: 'failing', share: 1 / 12 },
      { tone: 'passed', share: 8 / 12 },
      { tone: 'running', share: 3 / 12 },
    ],
    tooltip: '1 cancelled\n3 running\n8 passed\n37 skipped',
  },
  merge: full('ready', 'Nothing in the way of merging'),
}

const oneRunningAmongMany: Steps = {
  review: full('approved', '@anna: Approved'),
  checks: {
    parts: [
      { tone: 'passed', share: 40 / 41 },
      { tone: 'running', share: 1 / 41 },
    ],
    tooltip: '1 running\n40 passed',
  },
  merge: full('ready', 'Nothing in the way of merging'),
}

const afterBelow: Steps = {
  review: full('approved', '@jonas: Approved'),
  checks: full('passed', '8 passed'),
  merge: full('ready', 'Waits for #41 below, which is a draft', true),
}

const conflicts: Steps = {
  review: full('approved', '@anna: Approved'),
  checks: full('passed', '8 passed'),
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
  checks: {
    parts: [
      { tone: 'failing', share: 0.25 },
      { tone: 'passed', share: 0.5 },
    ],
    tooltip: '1 PR failing\n2 passing\n1 without checks',
  },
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
/** One running check among many that passed still shows. */
export const OneRunningAmongMany = meta.story({ args: { steps: oneRunningAmongMany } })
export const AfterBelow = meta.story({ args: { steps: afterBelow } })
export const Conflicts = meta.story({ args: { steps: conflicts } })
export const StackShares = meta.story({ args: { steps: stackShares } })
export const Loading = meta.story({ args: { steps: null } })
export const Draft = meta.story({ args: { steps: changesRequested, draft: true } })
