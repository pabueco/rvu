import preview from '../../../.storybook/preview'
import { h } from 'vue'
import { userEvent, within } from 'storybook/test'
import UButton from '@nuxt/ui/components/Button.vue'
import { inFrame } from '../../../.storybook/frame'
import RunEnding from './RunEnding.vue'

// Try again is the slot's, as the question's message and the review line each start their own again.
const meta = preview.meta({
  component: RunEnding,
  decorators: [inFrame('w-[480px] p-4')],
  args: { runId: 'run-1' },
  render: args => () =>
    h(RunEnding, args, () =>
      h(UButton, { label: 'Try again', icon: 'i-lucide-undo-2', size: 'sm', variant: 'soft', color: 'neutral' }),
    ),
})

/** Stopped, or cut off by rvu closing: nothing says why, so there's no output to show. */
export const Stopped = meta.story({ args: { runId: null } })

/** The agent stopped without finishing: its output says why. */
export const Failed = meta.story()

/** Show output open, scrolled to the run's last lines. */
export const OutputShown = meta.story({
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByText('Show output'))
  },
})
