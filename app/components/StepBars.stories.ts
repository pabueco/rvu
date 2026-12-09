import type { Step, Steps, StepTone } from '@core/views/prSteps'
import preview from '../../.storybook/preview'
import { checkSummaries, prs } from '../../.storybook/fixtures'
import StepBars from './StepBars.vue'

const full = (tone: StepTone, tooltip: string, outlined?: boolean): Step => ({
  parts: [{ tone, share: 1, outlined }],
  tooltip,
})

const approved: Steps = {
  review: full('approved', '@anna: Approved\n@jonas: Approved'),
  checks: full('passed', '8 checks passed'),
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
  checks: { parts: [{ tone: 'running', share: 0.5 }], tooltip: '5 running' },
  merge: full('ready', 'Nothing in the way of merging'),
}

const checksFailing: Steps = {
  review: { parts: [{ tone: 'approved', share: 0.5 }], tooltip: '@anna: Approved\n@jonas: Requested' },
  checks: full('failing', '2 failing'),
  merge: full('ready', 'Nothing in the way of merging'),
}

const afterBelow: Steps = {
  review: full('approved', '@jonas: Approved'),
  checks: full('passed', '8 checks passed'),
  merge: full('ready', 'Waits for #41 below, which is a draft', true),
}

const conflicts: Steps = {
  review: full('approved', '@anna: Approved'),
  checks: full('passed', '8 checks passed'),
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
    tooltip: 'Checks failing on 1 of 4 PRs',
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
export const ChecksFailing = meta.story({
  args: { steps: checksFailing, checksPopover: { checks: checkSummaries.failing, prUrl: prs.rateLimit.url } },
})
export const AfterBelow = meta.story({ args: { steps: afterBelow } })
export const Conflicts = meta.story({ args: { steps: conflicts } })
export const StackShares = meta.story({ args: { steps: stackShares } })
export const Loading = meta.story({ args: { steps: null } })
export const Draft = meta.story({ args: { steps: changesRequested, draft: true } })
