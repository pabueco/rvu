import { userEvent, within } from 'storybook/test'
import preview from '../../../.storybook/preview'
import { agentPushed, neverOpened, reviewedThenPushed, type SummaryFixture } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import StartingPointMenu from './StartingPointMenu.vue'

const meta = preview.meta({
  component: StartingPointMenu,
  decorators: [inFrame('w-[380px] h-[480px]')],
  parameters: { layout: 'fullscreen' },
})

/** The PR open on its page, with the compares its pushes need. */
const showing = ({ snapshot, compares, seenHeads }: SummaryFixture) =>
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
