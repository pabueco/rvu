import preview from '../../../.storybook/preview'
import { API, findings, findingsSnapshot, runningReview, thoroughReview } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import ReviewCard from './ReviewCard.vue'

const meta = preview.meta({
  component: ReviewCard,
  args: { now: Date.now() },
  decorators: [inFrame('w-[380px] p-1.5'), withWorkspace({ repos: [API], snapshots: [findingsSnapshot] })],
})

/** Three minutes in: its clock counts up, and the Actions row spins. */
export const Running = meta.story({ args: { review: runningReview } })

/** Ended while the viewer was elsewhere: a dot, and what's left to check, until they look at its findings. */
export const DoneUnread = meta.story({
  args: { review: { ...thoroughReview, readAt: null } },
  decorators: [withWorkspace({ findings: [findings.f1, findings.f2, findings.f3] })],
})
