import { watch } from 'vue'
import preview from '../../../.storybook/preview'
import {
  API,
  prFiles,
  reviewedFiles,
  reworkedWithoutAnswer,
  twoChangedSinceReview,
  type SummaryFixture,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { useCatchUp } from '~/composables/useCatchUp'
import Page from './Page.vue'

/**
 * The PR sam reviewed on s1, which jonas pushed to since, open on its page. Each story starts Catch up itself,
 * as the card does, so no step is shown, and so read, before the one it starts at.
 */
const showing = ({ snapshot, history, seenHeads }: SummaryFixture) =>
  withWorkspace({
    repos: [API],
    snapshots: [snapshot],
    history,
    seenHeads,
    selection: { kind: 'pr', prKey: snapshot.pr.key },
    // The files GitHub lists, which the file steps show, as s2 added the rate limiter among them.
    prFiles: { ...prFiles, headOid: snapshot.pr.headOid },
    files: reviewedFiles,
  })

const meta = preview.meta({
  component: Page,
  decorators: [inFrame('w-[1160px] h-[760px]'), showing(twoChangedSinceReview)],
  parameters: { layout: 'fullscreen' },
})

const startingAtFirst = withWorkspace({ setup: () => useCatchUp().start() })

/** Starts Catch up at `group` once git's comparison has listed its steps. */
const startingAt = (group: 'code' | 'files') =>
  withWorkspace({
    setup: () => {
      const catchUp = useCatchUp()
      watch(
        () => catchUp.steps.value.some(step => step.group === group),
        listed => {
          if (listed) catchUp.start(group)
        },
        { immediate: true },
      )
    },
  })

/** jonas's answer under sam's comment waits on sam, and comes first. */
export const WaitingOnYouStep = meta.story({ decorators: [startingAtFirst] })

/** jonas reworked the line under sam's comment without answering: the thread, with the push that changed it. */
export const CommentStep = meta.story({ decorators: [showing(reworkedWithoutAnswer), startingAt('code')] })

/** The rate limiter s2 added, as it changed since sam's review. */
export const FileStep = meta.story({ decorators: [startingAt('files')] })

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
