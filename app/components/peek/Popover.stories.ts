import { h } from 'vue'
import { userEvent, waitFor, within } from 'storybook/test'
import preview from '../../../.storybook/preview'
import {
  API,
  exportLinesUrl,
  linkedCodeCheckout,
  linkedCommentUrl,
  prs,
  rateLimitWithLinkedComment,
  WEB,
} from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import MarkdownBody from '../MarkdownBody.vue'
import Popover from './Popover.vue'

const TEXT = [
  `<p>This builds on the limits from <a href="${prs.rateLimit.url}">the rate-limit PR</a>, so exports stay responsive.</p>`,
  `<p>Sam asked about the status <a href="${linkedCommentUrl}">in a comment there</a>.</p>`,
  `<p>The wait comes from <a href="${exportLinesUrl}">these lines</a>.</p>`,
].join('')

const meta = preview.meta({
  component: Popover,
  decorators: [
    story => () => h('div', { class: 'p-6' }, [h(MarkdownBody, { html: TEXT, variant: 'comment' }), h(story())]),
    inFrame('w-[720px] h-[520px]'),
    withWorkspace({ repos: [WEB, API], snapshots: [rateLimitWithLinkedComment], ...linkedCodeCheckout }),
  ],
  parameters: { layout: 'fullscreen' },
})

/** Rests the pointer on a link until the popover is there. */
const hovering =
  (name: string) =>
  async ({ canvasElement }: { canvasElement: HTMLElement }) => {
    await userEvent.hover(within(canvasElement).getByRole('link', { name }))
    await waitFor(() => {
      if (!document.querySelector('[data-link-peek]')) throw new Error('The popover hasn’t opened.')
    })
  }

export const OnAPrLink = meta.story({ play: hovering('the rate-limit PR') })
export const OnACommentLink = meta.story({ play: hovering('in a comment there') })
export const OnACodeLink = meta.story({ play: hovering('these lines') })
