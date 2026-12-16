import preview from '../../../.storybook/preview'
import type { StartingPointChoice } from '@core/domain/startingPoint'
import { collapseKeys } from '@core/views/collapseKeys'
import {
  API,
  WEB,
  agentPushedAsked,
  crowdedSnapshots,
  drafts,
  prs,
  quietSinceReview,
  reviewInProgress,
  sessionStoreWithComments,
  snapshots,
  synced,
  threads,
  waitingSinceReview,
  type SummaryFixture,
  viewer,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { useCollapsed } from '~/composables/useCollapsed'
import { usePreferences } from '~/composables/usePreferences'
import { usePrSummary } from '~/composables/usePrSummary'
import { useStartingPoint } from '~/composables/useStartingPoint'
import ThreadList from './ThreadList.vue'

const meta = preview.meta({
  component: ThreadList,
  decorators: [
    inFrame('w-[380px] h-[760px]'),
    withWorkspace({ repos: [WEB, API], snapshots, syncStates: { [WEB]: synced(), [API]: synced() } }),
  ],
  parameters: { layout: 'fullscreen' },
})

export const Inbox = meta.story({})

/** Threads under their stack and PR, one of them open. */
export const Grouped = meta.story({
  decorators: [
    withWorkspace({
      selectedThreadKey: threads.rateCode.key,
      setup: () => void usePreferences().setFolderView('inbox', 'grouped'),
    }),
  ],
})

export const Waiting = meta.story({ decorators: [withWorkspace({ selection: { kind: 'folder', id: 'waiting' } })] })

/** Who has waited longest on the viewer first. */
export const LongestWaiting = meta.story({
  decorators: [withWorkspace({ setup: () => void usePreferences().setFolderSort('inbox', 'waiting') })],
})

export const WithDrafts = meta.story({ decorators: [withWorkspace({ drafts })] })

/** A PR's own threads, as PR view lists them. */
export const OnePr = meta.story({
  decorators: [withWorkspace({ selection: { kind: 'pr', prKey: prs.rateLimit.key } })],
})

/** A comment of the review in progress, in a section of its own. */
export const ReviewInProgress = meta.story({
  decorators: [
    withWorkspace({
      snapshots: [...snapshots.filter(s => s.pr.key !== reviewInProgress.pr.key), reviewInProgress],
      selection: { kind: 'pr', prKey: reviewInProgress.pr.key },
    }),
  ],
})

export const Empty = meta.story({ decorators: [withWorkspace({ snapshots: [] })] })

export const NoRepos = meta.story({ decorators: [withWorkspace({ repos: [], snapshots: [] })] })

export const Crowded = meta.story({ decorators: [withWorkspace({ snapshots: [...snapshots, ...crowdedSnapshots] })] })

const SINCE_YOUR_REVIEW: StartingPointChoice = { kind: 'review', login: viewer.login }

/** A PR's threads from the starting point `point`, as its tab row's picker leaves them, with the quiet line folded or not. */
const sincePoint = (
  { snapshot, history, seenHeads }: SummaryFixture,
  { unfolded = false, point = SINCE_YOUR_REVIEW }: { unfolded?: boolean; point?: StartingPointChoice } = {},
) =>
  withWorkspace({
    snapshots: [snapshot],
    history,
    seenHeads,
    selection: { kind: 'pr', prKey: snapshot.pr.key },
    setup: () => {
      // Whether the quiet threads are folded outlives a story, so each one sets it.
      useCollapsed().setCollapsed([collapseKeys.quietThreads(snapshot.pr.key)], !unfolded)
      useStartingPoint().pick(point)
      // The tab row compares the PR, which isn't in this frame.
      usePrSummary()
    },
  })

/** Only the thread whose code changed since sam's review, the ones nothing touched folded into a line. */
export const SinceYourReview = meta.story({ decorators: [sincePoint(quietSinceReview)] })

/** The quiet line opened, the quiet threads below it in their sections, the resolved one's open too. */
export const SinceYourReviewUnfolded = meta.story({
  decorators: [sincePoint(quietSinceReview, { unfolded: true })],
})

/** One of the quiet threads is sam's question to jonas, which the line names. */
export const QuietWaitingOnSomeone = meta.story({ decorators: [sincePoint(waitingSinceReview)] })

/** Since sam's review, while git still compares: only threads with new messages, and a line saying so. */
export const ComparingSinceYourReview = meta.story({
  decorators: [
    sincePoint({
      ...quietSinceReview,
      history: {
        ...quietSinceReview.history,
        diffs: Object.fromEntries(Object.keys(quietSinceReview.history.diffs).map(range => [range, 'pending'])),
      },
    }),
  ],
})

/**
 * sam's own PR from the agent's last push, the line unfolded: jonas's question is listed and coderabbit's comment
 * below the line, each in a Needs you section. Only the first offers Copy for agent, which takes both.
 */
export const OwnPrQuietNeedsYouUnfolded = meta.story({
  decorators: [sincePoint(agentPushedAsked, { unfolded: true, point: { kind: 'push', key: 'push:p3' } })],
})

/** The viewer's own PR with two code comments waiting on them, which Copy for agent takes from the Needs you header. */
export const OwnPrNeedsYou = meta.story({
  decorators: [
    withWorkspace({
      snapshots: [sessionStoreWithComments],
      selection: { kind: 'pr', prKey: sessionStoreWithComments.pr.key },
      // The tab row compares the PR, which isn't in this frame.
      setup: () => void usePrSummary(),
    }),
  ],
})
