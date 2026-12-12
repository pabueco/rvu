import preview from '../../../.storybook/preview'
import {
  API,
  agents,
  emptyReview,
  f1Commented,
  f1Draft,
  f5SeenAgain,
  failedReview,
  findings,
  findingsSnapshot,
  interruptedReview,
  prs,
  questionsHistory,
  reviewTypes,
  runningReview,
  stoppedReview,
  thoroughReview,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { collapseKeys } from '@core/views/collapseKeys'
import { agentsPreference, reviewTypesPreference } from '~/composables/preferences/settings'
import { useAgentFindings } from '~/composables/useAgentFindings'
import { useCollapsed } from '~/composables/useCollapsed'
import FindingList from './FindingList.vue'

const meta = preview.meta({
  component: FindingList,
  decorators: [
    inFrame('w-[380px] h-[760px]'),
    withWorkspace({
      repos: [API],
      snapshots: [findingsSnapshot],
      selection: { kind: 'pr', prKey: prs.rateLimit.key },
      prTab: 'agent',
      // Gives the repo its checkout, which Run review needs.
      history: questionsHistory,
      setup: () => {
        void agentsPreference.set(agents)
        void reviewTypesPreference.set(reviewTypes)
      },
    }),
  ],
  parameters: { layout: 'fullscreen' },
})

/** Two review types, so Run review is a menu of them. */
export const NoReviewYet = meta.story()

// "Starting the review…" and "Stopping…" show only while a run is prepared, which is private to
// `useAgentReviews`, so they have no story.

/** Three minutes in, with two findings reported so far. */
export const Running = meta.story({
  decorators: [
    withWorkspace({
      reviews: [runningReview],
      findings: [findings.f1, findings.f3],
      setup: () => void (useAgentFindings().selectedKey.value = 'f1'),
    }),
  ],
})

const everySection = withWorkspace({
  reviews: [thoroughReview],
  findings: [f1Commented, findings.f2, findings.f3, findings.f4, f5SeenAgain, findings.f6],
  drafts: [f1Draft],
  setup: () => {
    useCollapsed().expand(collapseKeys.findingSection('dismissed', prs.rateLimit.key))
    useAgentFindings().selectedKey.value = 'f2'
  },
})

/** Every section: one comment still a draft, and Dismissed opened, with one seen again. */
export const ToCheckAndDismissed = meta.story({ decorators: [everySection] })

/** As narrow as the app lets the middle pane get: the review line's text gives way to its buttons. */
export const NarrowPane = meta.story({ decorators: [inFrame('w-[260px] h-[760px]'), everySection] })

/** The review found nothing: its summary sits under the review line instead. */
export const NothingFound = meta.story({ decorators: [withWorkspace({ reviews: [emptyReview] })] })

/** The agent ended before finishing: what it reported stays, and Try again starts from it. */
export const ReviewFailed = meta.story({
  decorators: [withWorkspace({ reviews: [failedReview], findings: [findings.f1, findings.f3] })],
})

/** Stopped by the viewer: Try again sits under the line, which keeps Run review and its menu. */
export const ReviewStopped = meta.story({
  decorators: [withWorkspace({ reviews: [stoppedReview], findings: [findings.f1, findings.f3] })],
})

/** Cut off by a restart while it ran: Try again sits under the line, which keeps Run review and its menu. */
export const ReviewInterrupted = meta.story({
  decorators: [withWorkspace({ reviews: [interruptedReview], findings: [findings.f1, findings.f3] })],
})
