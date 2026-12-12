import preview from '../../../.storybook/preview'
import type { Part as PartRecord } from '@core/agents/parts'
import {
  API,
  agents,
  bomFinding,
  fileTexts,
  findings,
  findingsSnapshot,
  logsRefusals,
  mapReview,
  moveTexts,
  movesCsvHelpers,
  movesQuote,
  prs,
  questionsHistory,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { agentsPreference } from '~/composables/preferences/settings'
import Part from './Part.vue'

const meta = preview.meta({
  component: Part,
  decorators: [
    inFrame('w-[640px] h-[860px]'),
    withWorkspace({
      repos: [API],
      snapshots: [findingsSnapshot],
      selection: { kind: 'pr', prKey: prs.rateLimit.key },
      prTab: 'agent',
      history: questionsHistory,
      files: { ...fileTexts, ...moveTexts },
      reviews: [mapReview],
      // f2, the missing byte order mark, sits on the line the move changed.
      findings: Object.values(findings).map(finding => (finding.key === bomFinding.key ? bomFinding : finding)),
      setup: () => void agentsPreference.set(agents),
    }),
  ],
  parameters: { layout: 'fullscreen' },
})

const showing = (part: PartRecord) => ({ args: { part, review: mapReview } })

/** Board S3's claim: the helpers moved as they were but for the header line, with the finding on it to check. */
export const WithMove = meta.story(showing(movesCsvHelpers))

/** A move that changed no line: a quiet line instead of the code. */
export const MovedAsTheyWere = meta.story(showing(movesQuote))

/** A claim the code doesn't do, so it has no code to show. */
export const ClaimMissing = meta.story(showing(logsRefusals))
