import preview from '../../../.storybook/preview'
import {
  API,
  agents,
  findingsSnapshot,
  mapReview,
  prs,
  questionsHistory,
  reviewTypes,
  runningMapReview,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { agentsPreference, reviewTypesPreference } from '~/composables/preferences/settings'
import { useAgentParts } from '~/composables/useAgentParts'
import PartList from './PartList.vue'

const meta = preview.meta({
  component: PartList,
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

/** Thorough and Code quality, of which only Thorough breaks the PR down, so Run review is a button for it. */
export const NoBreakdownYet = meta.story({
  decorators: [withWorkspace({ setup: () => void reviewTypesPreference.set(reviewTypes.slice(0, 2)) })],
})

const selectFirst = () => void (useAgentParts().selectedPartId.value = 'p1')

/** Two minutes in, with the first two claims reported so far. */
export const Running = meta.story({
  decorators: [withWorkspace({ reviews: [runningMapReview], setup: selectFirst })],
})

/** The map done: Mechanical and Tests folded, and the lines no part covers closing the list. */
export const MechanicalFolded = meta.story({
  decorators: [withWorkspace({ reviews: [mapReview], setup: selectFirst })],
})
