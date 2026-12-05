import preview from '../../../.storybook/preview'
import {
  agentPushed,
  answeredSinceReview,
  parentPushMissing,
  prFiles,
  reviewedLatest,
  reviewedThenPushed,
  type SummaryFixture,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import type { StoryHistory } from '../../../.storybook/platform/tauri'
import { withWorkspace, type WorkspaceSeed } from '../../../.storybook/workspace'
import { usePreferences } from '~/composables/usePreferences'
import { useStartingPoint } from '~/composables/useStartingPoint'
import Card from './Card.vue'

const meta = preview.meta({
  component: Card,
  decorators: [inFrame('w-[380px] h-[420px] p-1.5')],
  parameters: { layout: 'fullscreen' },
})

/** The PR open on its page, with the history its heads need. */
const showing = ({ snapshot, history, seenHeads }: SummaryFixture, seed: WorkspaceSeed = {}) =>
  withWorkspace({
    snapshots: [snapshot],
    history,
    seenHeads,
    selection: { kind: 'pr', prKey: snapshot.pr.key },
    ...seed,
  })

/** reviewedThenPushed with the history of the head sam reviewed changed as given. */
function reviewedHeadWith(change: (history: StoryHistory) => StoryHistory): SummaryFixture {
  return { ...reviewedThenPushed, history: change(reviewedThenPushed.history) }
}

/** reviewedThenPushed with git answering the diff of the head sam reviewed as given. */
const reviewedHeadDiffing = (answer: 'pending' | 'failing') =>
  reviewedHeadWith(history => ({
    ...history,
    diffs: { ...history.diffs, [`${reviewedThenPushed.snapshot.pr.baseOid}..s1`]: answer },
  }))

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

/** git hasn't answered the diff yet: the waiting part shows, and below it a quiet loading line. */
export const Loading = meta.story({ decorators: [showing(reviewedHeadDiffing('pending'))] })

/** The head sam reviewed is gone from GitHub, so the card shows all changes and says why. */
export const EarlierVersionGone = meta.story({
  decorators: [showing(reviewedHeadWith(history => ({ ...history, gone: ['s1'] })))],
})

/** git failed the diff: the card says it couldn’t compare, and why, in place of the rows. */
export const CouldntCompare = meta.story({ decorators: [showing(reviewedHeadDiffing('failing'))] })

/** The head sam reviewed sits on a parent push GitHub left off the PR's timeline: the card can't tell what changed, in place of the counts. */
export const CantTellWhatChanged = meta.story({ decorators: [showing(parentPushMissing)] })

/** All changes picked: how big the PR is, and Catch up goes through every open comment and file. */
export const AllChanges = meta.story({
  decorators: [
    showing(reviewedThenPushed, {
      // On All changes, Catch up goes through the files one by one, so its count needs them loaded.
      prFiles: { ...prFiles, headOid: reviewedThenPushed.snapshot.pr.headOid },
      setup: () => useStartingPoint().pick({ kind: 'all' }),
    }),
  ],
})
