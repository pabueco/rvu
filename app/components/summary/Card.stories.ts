import preview from '../../../.storybook/preview'
import {
  agentPushed,
  answeredSinceReview,
  reviewedLatest,
  reviewedThenPushed,
  type SummaryFixture,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import type { StoryCompare } from '../../../.storybook/services'
import { withWorkspace } from '../../../.storybook/workspace'
import { usePreferences } from '~/composables/usePreferences'
import { useStartingPoint } from '~/composables/useStartingPoint'
import Card from './Card.vue'

const meta = preview.meta({
  component: Card,
  decorators: [inFrame('w-[380px] h-[420px] p-1.5')],
  parameters: { layout: 'fullscreen' },
})

/** A fixture whose compares may also be pending or gone. */
type Shown = Pick<SummaryFixture, 'snapshot' | 'seenHeads'> & { compares: Record<string, StoryCompare> }

/** The PR open on its page, with the compares its heads need. */
const showing = ({ snapshot, compares, seenHeads }: Shown, seed: { setup?: () => void } = {}) =>
  withWorkspace({
    snapshots: [snapshot],
    compares,
    seenHeads,
    selection: { kind: 'pr', prKey: snapshot.pr.key },
    ...seed,
  })

/** reviewedThenPushed with the compare of the head sam reviewed answering as given. */
function reviewedHeadComparing(answer: StoryCompare | null): Shown {
  const key = `${reviewedThenPushed.snapshot.pr.baseOid}...s1`
  const others = Object.fromEntries(Object.entries(reviewedThenPushed.compares).filter(([seeded]) => seeded !== key))
  return { ...reviewedThenPushed, compares: answer ? { ...others, [key]: answer } : others }
}

/** jonas asked sam to look again after two pushes: a reply waits, and the code under sam's comment changed. */
export const ReviewRequestedAgain = meta.story({ decorators: [showing(reviewedThenPushed)] })

/** sam's own PR an agent pushed fixes to: the code under coderabbit's comment changed, and Copy for agent sits by Catch up. */
export const OwnPrAfterAgentPushes = meta.story({
  decorators: [showing(agentPushed, { setup: () => void usePreferences().setCountedBots(['coderabbitai']) })],
})

/** sam reviewed the latest head and nobody has answered since: only the starting point and Nothing new. */
export const NothingNew = meta.story({ decorators: [showing(reviewedLatest)] })

/** jonas answered without pushing: the reply waits on sam, and nothing changed below the starting point. */
export const OnlyWaitingOnYou = meta.story({ decorators: [showing(answeredSinceReview)] })

export const Folded = meta.story({
  decorators: [showing(reviewedThenPushed, { setup: () => void usePreferences().setSummaryFolded(true) })],
})

/** Since you looked, jonas only restacked onto main, which the card leaves out. */
export const OnlyRestacked = meta.story({
  decorators: [showing(reviewedThenPushed, { setup: () => useStartingPoint().pick({ kind: 'looked' }) })],
})

/** GitHub hasn't answered the compare yet: the waiting part shows, and below it a quiet loading line. */
export const Loading = meta.story({ decorators: [showing(reviewedHeadComparing('pending'))] })

/** The head sam reviewed is gone from GitHub, so the card shows all changes and says why. */
export const EarlierVersionGone = meta.story({ decorators: [showing(reviewedHeadComparing('gone'))] })

/** The compare failed for another reason, which the card says in place of the rows. */
export const CouldntCompare = meta.story({ decorators: [showing(reviewedHeadComparing(null))] })

/** All changes picked: how big the PR is, and Catch up goes through every open comment and file. */
export const AllChanges = meta.story({
  decorators: [showing(reviewedThenPushed, { setup: () => useStartingPoint().pick({ kind: 'all' }) })],
})
