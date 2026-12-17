import { h } from 'vue'
import { userEvent, waitFor, within } from 'storybook/test'
import preview from '../../../.storybook/preview'
import { inFrame } from '../../../.storybook/frame'
import MarkdownBody from '../MarkdownBody.vue'
import Popover from './Popover.vue'

const TEXT =
  '<p>This builds on the limits from <a href="https://github.com/acme/api/pull/112">the rate-limit PR</a>, so exports stay responsive.</p>'

const meta = preview.meta({
  component: Popover,
  decorators: [
    story => () => h('div', { class: 'p-6' }, [h(MarkdownBody, { html: TEXT, variant: 'comment' }), h(story())]),
    inFrame('w-[640px] h-[420px]'),
  ],
  parameters: { layout: 'fullscreen' },
  play: async ({ canvasElement }) => {
    await userEvent.hover(within(canvasElement).getByRole('link'))
    await waitFor(() => {
      if (!document.querySelector('[data-link-peek]')) throw new Error('The popover hasn’t opened.')
    })
  },
})

export const OnALink = meta.story({})
