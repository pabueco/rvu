import { userEvent, within } from 'storybook/test'
import type { StartingPointChoice } from '@core/domain/startingPoint'
import preview from '../../../.storybook/preview'
import {
  agentPushed,
  linus,
  neverOpened,
  parentPushMissing,
  reviewedThenPushed,
  viewer,
  type SummaryFixture,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { useStartingPoint } from '~/composables/useStartingPoint'
import StartingPointMenu from './StartingPointMenu.vue'

const meta = preview.meta({
  component: StartingPointMenu,
  decorators: [inFrame('w-[380px] h-[480px] items-end')],
  parameters: { layout: 'fullscreen' },
})

/** The PR open on its page, with the history its pushes need, starting where `pick` says. */
const showing = ({ snapshot, history, seenHeads }: SummaryFixture, pick?: StartingPointChoice) =>
  withWorkspace({
    snapshots: [snapshot],
    history,
    seenHeads,
    selection: { kind: 'pr', prKey: snapshot.pr.key },
    // The pick lasts a visit, which the story's seed starts.
    setup: () => {
      if (pick) useStartingPoint().pick(pick)
    },
  })

/** The menu shows open, as picking a starting point does. */
async function openMenu({ canvasElement }: { canvasElement: HTMLElement }) {
  await userEvent.click(within(canvasElement).getByLabelText('Starting point'))
}

/** Arriving at jonas's PR: nothing picked, so the picker reads All changes, dim. */
export const AllChanges = meta.story({ decorators: [showing(reviewedThenPushed)] })

const SINCE_YOUR_REVIEW: StartingPointChoice = { kind: 'review', login: viewer.login }

/** sam picked his review: the label turns bright, and an × to go back to All changes takes the chevron's place. */
export const SinceYourReview = meta.story({ decorators: [showing(reviewedThenPushed, SINCE_YOUR_REVIEW)] })

/** sam picked linus's approval, from the PR's first head: the label names linus. */
export const SinceLinussReview = meta.story({
  decorators: [showing(reviewedThenPushed, { kind: 'review', login: linus.login })],
})

/** On the Files tab's Local version, which has no pushes to compare: dim, and the pick waits for Remote. */
export const DisabledOnLocal = meta.story({
  args: { disabled: true },
  decorators: [showing(reviewedThenPushed, SINCE_YOUR_REVIEW)],
})

/**
 * jonas's PR sam, linus and coderabbit reviewed: each row starts with a face or an icon, and says what picking
 * it shows in files and threads. Since you looked and the bot's review have nothing new, so they're dimmed.
 * Below, jonas's two pushes, and the restack after them folded into one line.
 */
export const MenuOpen = meta.story({ decorators: [showing(reviewedThenPushed)], play: openMenu })

/**
 * sam's own PR an agent pushed to: Since you looked is there, and there's no review to start from. Pushes name
 * only a login, so the agent shows as a person would.
 */
export const OwnPr = meta.story({ decorators: [showing(agentPushed)], play: openMenu })

/** A PR sam was asked to review and never opened: only All changes and the pushes. */
export const NeverOpened = meta.story({ decorators: [showing(neverOpened)], play: openMenu })

/** git failed the diff of jonas's first push's starting head, so that push says it couldn’t compare. */
export const PushCouldntCompare = meta.story({
  decorators: [
    showing({
      ...reviewedThenPushed,
      history: {
        ...reviewedThenPushed.history,
        diffs: { ...reviewedThenPushed.history.diffs, [`${reviewedThenPushed.snapshot.pr.baseOid}..s0`]: 'failing' },
      },
    }),
  ],
  play: openMenu,
})

/** jonas's first two pushes sit on parent pushes GitHub left off the PR's timeline, so they can't tell what they changed. */
export const PushCantTell = meta.story({ decorators: [showing(parentPushMissing)], play: openMenu })

/** jonas's PR while git still compares every head. */
const comparing: SummaryFixture = {
  ...reviewedThenPushed,
  history: {
    ...reviewedThenPushed.history,
    diffs: Object.fromEntries(Object.keys(reviewedThenPushed.history.diffs).map(range => [range, 'pending'])),
  },
}

/**
 * git still compares jonas's pushes, so the section holds one Loading pushes… row until they're in, then folds the
 * restacks. The rows that compare say nothing under them yet.
 */
export const PushesLoading = meta.story({ decorators: [showing(comparing)], play: openMenu })

const FROM_JONASS_PUSH: StartingPointChoice = { kind: 'push', key: 'push:s2' }

/** sam picked jonas's push from 5 hours ago. Closed, the menu compares nothing, and the picker still names the push. */
export const FromJonassPush = meta.story({ decorators: [showing(comparing, FROM_JONASS_PUSH)] })

/** The same, open while the pushes compare: the picked push keeps its row above Loading pushes…. */
export const FromJonassPushLoading = meta.story({ decorators: [showing(comparing, FROM_JONASS_PUSH)], play: openMenu })
