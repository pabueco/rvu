import { userEvent, within } from 'storybook/test'
import preview from '../../../.storybook/preview'
import type { Finding as FindingRecord } from '@core/agents/findings'
import {
  API,
  agents,
  f1Addressed,
  f1Commented,
  f1Draft,
  f2RepeatsYours,
  f5SeenAgain,
  f5Worse,
  fileTexts,
  findingFollowUp,
  findings,
  findingsSnapshot,
  jonas,
  laterHistory,
  ownSummarySnapshot,
  prs,
  pushedSnapshot,
  questionsHistory,
  thoroughReview,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace, type WorkspaceSeed } from '../../../.storybook/workspace'
import { agentsPreference } from '~/composables/preferences/settings'
import Finding from './Finding.vue'

const meta = preview.meta({
  component: Finding,
  decorators: [
    inFrame('w-[640px] h-[860px]'),
    withWorkspace({
      repos: [API],
      snapshots: [findingsSnapshot],
      selection: { kind: 'pr', prKey: prs.rateLimit.key },
      prTab: 'agent',
      history: questionsHistory,
      files: fileTexts,
      reviews: [thoroughReview],
      setup: () => void agentsPreference.set(agents),
    }),
  ],
  parameters: { layout: 'fullscreen' },
})

/** Shows the finding, with the review's other findings around it as Agent › Findings has them. */
const showing = (finding: FindingRecord, seed: WorkspaceSeed = {}) => ({
  args: { finding },
  decorators: [
    withWorkspace({
      findings: Object.values(findings).map(other => (other.key === finding.key ? finding : other)),
      ...seed,
    }),
  ],
})

export const ToCheck = meta.story(showing(findings.f1))

/** Repeats coderabbit's thread, and says what the agent couldn't confirm. */
export const CouldntConfirm = meta.story(showing(findings.f2))

/** Repeats the viewer's own review summary: it says "you", and a reply goes to the main conversation. */
export const RepeatsYourReview = meta.story(showing(f2RepeatsYours, { snapshots: [ownSummarySnapshot] }))

export const Agreed = meta.story(showing(findings.f4))

/** After Comment on the PR: agreed, with the comment still the viewer's draft. */
export const DraftComment = meta.story(showing(f1Commented, { drafts: [f1Draft] }))

/** Dismissed as wrong, with a note: the picked reason stands out from the others. */
export const Dismissed = meta.story(showing(findings.f5))

/** jonas's own PR: the finding goes to an agent, not to GitHub. */
const ownPr = showing(findings.f1, { viewer: { login: jonas.login, teams: [] } })

export const OwnPr = meta.story(ownPr)

/** As narrow as the detail pane gets: the footer's four buttons wrap. */
export const OwnPrNarrow = meta.story({ ...ownPr, decorators: [inFrame('w-[340px] h-[860px]'), ...ownPr.decorators] })

/** jonas pushed after the review, changing f1's lines. */
export const CodeChangedSince = meta.story(showing(findings.f1, { snapshots: [pushedSnapshot], history: laterHistory }))

/** Dismissed, and a later review reported it again: it stays dismissed, with the line in its ⋯ menu, open here. */
export const SeenAgainAfterDismissal = meta.story({
  ...showing(f5SeenAgain),
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByLabelText('More'))
  },
})

/** Dismissed, and a later review found it worse: it's back to check. */
export const WorseSinceDismissed = meta.story(showing(f5Worse))

/** A later review found the code that addressed it. */
export const Addressed = meta.story(showing(f1Addressed, { history: laterHistory }))

/** Agreed, with a follow-up asked about it. */
export const FollowUp = meta.story(showing(f1Commented, { questions: [findingFollowUp] }))
