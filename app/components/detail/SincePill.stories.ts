import type { SummaryFixture } from '../../../.storybook/fixtures'
import preview from '../../../.storybook/preview'
import { agentPushedWaiting, reviewedThenPushed } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { usePrSummary } from '~/composables/usePrSummary'
import { useWorkspace } from '~/composables/useWorkspace'
import SincePill from './SincePill.vue'

const meta = preview.meta({
  component: SincePill,
  decorators: [inFrame('w-[320px] h-[64px] items-end justify-center px-3')],
  parameters: { layout: 'fullscreen' },
})

/**
 * Arriving at the PR's page, with the history its pushes need. The tab row's summary compares the
 * suggested reference. `newHead` is an arrival that moved the seen heads, which Since you looked needs.
 */
const arriving = ({ snapshot, history, seenHeads }: SummaryFixture, { newHead = false } = {}) =>
  withWorkspace({
    repos: [snapshot.pr.repo],
    snapshots: [snapshot],
    history,
    seenHeads,
    selection: { kind: 'pr', prKey: snapshot.pr.key },
    setup: () => {
      useWorkspace().subjectVisit.value = { key: snapshot.pr.key, choice: { kind: 'all' }, newHead }
      usePrSummary()
    },
  })

/** jonas pushed code since sam's review, so it's sam's turn: blue. */
export const YourTurn = meta.story({ decorators: [arriving(reviewedThenPushed)] })

/** An agent pushed to sam's own PR while it waits on its reviewer, so it isn't sam's turn: grey. */
export const NotYourTurn = meta.story({ decorators: [arriving(agentPushedWaiting, { newHead: true })] })
