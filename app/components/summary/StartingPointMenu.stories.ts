import { userEvent, within } from 'storybook/test'
import preview from '../../../.storybook/preview'
import {
  agentPushed,
  neverOpened,
  parentPushMissing,
  reviewedThenPushed,
  type SummaryFixture,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import type { StoryCompare } from '../../../.storybook/services'
import { withWorkspace } from '../../../.storybook/workspace'
import StartingPointMenu from './StartingPointMenu.vue'

const meta = preview.meta({
  component: StartingPointMenu,
  decorators: [inFrame('w-[380px] h-[480px]')],
  parameters: { layout: 'fullscreen' },
})

/** A fixture whose compares may also fail. */
type Shown = Pick<SummaryFixture, 'snapshot' | 'seenHeads'> & { compares: Record<string, StoryCompare> }

/** The PR open on its page, with the compares its pushes need. */
const showing = ({ snapshot, compares, seenHeads }: Shown) =>
  withWorkspace({ snapshots: [snapshot], compares, seenHeads, selection: { kind: 'pr', prKey: snapshot.pr.key } })

/** The menu shows open, as picking a starting point does. */
async function openMenu({ canvasElement }: { canvasElement: HTMLElement }) {
  await userEvent.click(within(canvasElement).getByRole('button'))
}

/** jonas's PR sam reviewed: all three options, two pushes, and the restack after them folded. */
export const SomeoneElsesPr = meta.story({ decorators: [showing(reviewedThenPushed)], play: openMenu })

/** sam's own PR an agent pushed to: Since you looked is current, and there's no review to start from. */
export const OwnPr = meta.story({ decorators: [showing(agentPushed)], play: openMenu })

/** A PR sam was asked to review and never opened: only All changes and the pushes. */
export const NeverOpened = meta.story({ decorators: [showing(neverOpened)], play: openMenu })

/** GitHub failed the compare of jonas's first push's starting head, so that push says it couldn’t compare. */
export const PushCouldntCompare = meta.story({
  decorators: [
    showing({
      ...reviewedThenPushed,
      compares: { ...reviewedThenPushed.compares, [`${reviewedThenPushed.snapshot.pr.baseOid}...s0`]: 'down' },
    }),
  ],
  play: openMenu,
})

/** jonas's first two pushes sit on parent pushes GitHub left off the PR's timeline, so they can't tell what they changed. */
export const PushCantTell = meta.story({ decorators: [showing(parentPushMissing)], play: openMenu })
