import { watch } from 'vue'
import preview from '../../../.storybook/preview'
import {
  agentPushedChecked,
  agentPushedWithWorkLeft,
  API,
  approvingDraft,
  prFiles,
  reviewedFiles,
  reviewedLatest,
  replyInPendingReview,
  reviewedThenPushed,
  reworkedWithoutAnswer,
  twoChangedSinceReview,
  type SummaryFixture,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import type { PrFiles } from '~/composables/prFiles/load'
import { useCatchUp } from '~/composables/useCatchUp'
import { usePreferences } from '~/composables/usePreferences'
import { summaryChanges } from '~/composables/usePrSummary'
import { useStartingPoint } from '~/composables/useStartingPoint'
import Page from './Page.vue'

/**
 * The PR sam reviewed on s1, which jonas pushed to since, open on its page. Each story starts Catch up itself,
 * as the card does, so no step is shown, and so read, before the one it starts at.
 */
const showing = (
  { snapshot, history, seenHeads }: SummaryFixture,
  // The files GitHub lists, which the file steps show, as s2 added the rate limiter among them.
  files: PrFiles = { ...prFiles, headOid: snapshot.pr.headOid },
) =>
  withWorkspace({
    repos: [API],
    snapshots: [snapshot],
    history,
    seenHeads,
    selection: { kind: 'pr', prKey: snapshot.pr.key },
    prFiles: files,
    files: reviewedFiles,
  })

const meta = preview.meta({
  component: Page,
  decorators: [inFrame('w-[1160px] h-[760px]'), showing(twoChangedSinceReview)],
  parameters: { layout: 'fullscreen' },
})

const startingAtFirst = withWorkspace({ setup: () => useCatchUp().start() })

/** Runs `then` once git's comparison has listed `group`'s steps, by when the starting point has settled too. */
const onceListed = (group: 'code' | 'files', then: (catchUp: ReturnType<typeof useCatchUp>) => void) =>
  withWorkspace({
    setup: () => {
      const catchUp = useCatchUp()
      watch(
        () => catchUp.steps.value.some(step => step.group === group),
        listed => {
          if (listed) then(catchUp)
        },
        { immediate: true },
      )
    },
  })

const startingAt = (group: 'code' | 'files') => onceListed(group, catchUp => catchUp.start(group))

/** Goes to the last step, past the files it lists. */
const goingTo = (key: 'review' | 'handoff') =>
  onceListed('files', catchUp => {
    catchUp.start()
    catchUp.go(key)
  })

/** jonas's answer under sam's comment waits on sam, and comes first. */
export const WaitingOnYouStep = meta.story({ decorators: [startingAtFirst] })

/** jonas reworked the line under sam's comment without answering: the thread, with the push that changed it. */
export const CommentStep = meta.story({ decorators: [showing(reworkedWithoutAnswer), startingAt('code')] })

/** The rate limiter s2 added, as it changed since sam's review. The PR's whole count would overstate the diff. */
export const FileStep = meta.story({ decorators: [startingAt('files')] })

/** All changes picked: every file is a step, with how much the PR changed it, which is what its diff shows. */
export const FileStepOnAllChanges = meta.story({
  decorators: [withWorkspace({ setup: () => useStartingPoint().pick({ kind: 'all' }) }), startingAt('files')],
})

/** git hasn't answered the diff of the head sam reviewed: only what waits on sam is listed, and why. */
export const Comparing = meta.story({
  decorators: [
    showing({
      ...twoChangedSinceReview,
      history: {
        ...twoChangedSinceReview.history,
        diffs: {
          ...twoChangedSinceReview.history.diffs,
          [`${twoChangedSinceReview.snapshot.pr.baseOid}..s1`]: 'pending',
        },
      },
    }),
    startingAtFirst,
  ],
})

/** sam's review of jonas's PR, last: the round in a line and the verdicts, waiting for one to be picked. */
export const ReviewStep = meta.story({ decorators: [showing(reviewedThenPushed), goingTo('review')] })

/** sam answered jonas into the review on the first step: it waits, and goes out with the verdict picked here. */
export const CommentWaitsInReview = meta.story({
  decorators: [showing(replyInPendingReview), goingTo('review')],
})

/** Approve picked: its button lit, and the main thread's box for the review, without a verdict menu of its own. */
export const Approving = meta.story({
  decorators: [showing(reviewedThenPushed), withWorkspace({ drafts: [approvingDraft] }), goingTo('review')],
})

/** Approve picked with a comment waiting: the box lists it, as it goes out with the review. */
export const ApprovingWithCommentWaiting = meta.story({
  decorators: [showing(replyInPendingReview), withWorkspace({ drafts: [approvingDraft] }), goingTo('review')],
})

/** sam already reviewed today's head, so the step is checked and only leads back. */
export const Reviewed = meta.story({ decorators: [showing(reviewedLatest), startingAtFirst] })

/** sam's own PR, with coderabbit's comment resolved and the agent's files seen: nothing's left to check. */
export const OwnPrDone = meta.story({
  decorators: [showing(agentPushedChecked, agentPushedChecked.prFiles), goingTo('handoff')],
})

/** sam's own PR with steps left, and coderabbit's comment on an untouched line to copy for an agent. */
export const HandoffWithWorkLeft = meta.story({
  decorators: [
    showing(agentPushedWithWorkLeft),
    withWorkspace({ setup: () => void usePreferences().setCountedBots(['coderabbitai']) }),
    goingTo('handoff'),
  ],
})

/** git failed the diff of the head sam last looked at, so what's still open for an agent isn't known. */
export const HandoffCouldntCompare = meta.story({
  decorators: [
    showing({
      ...agentPushedWithWorkLeft,
      history: {
        ...agentPushedWithWorkLeft.history,
        diffs: {
          ...agentPushedWithWorkLeft.history.diffs,
          [`${agentPushedWithWorkLeft.snapshot.pr.baseOid}..p1`]: 'failing',
        },
      },
    }),
    withWorkspace({
      setup: () => {
        void usePreferences().setCountedBots(['coderabbitai'])
        // No file steps come to wait for, and by the failure the starting point has settled.
        watch(
          () => summaryChanges.value?.kind === 'failed',
          failed => {
            if (!failed) return

            useCatchUp().start()
            useCatchUp().go('handoff')
          },
          { immediate: true },
        )
      },
    }),
  ],
})
