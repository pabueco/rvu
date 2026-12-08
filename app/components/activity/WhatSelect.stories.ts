import preview from '../../../.storybook/preview'
import { userEvent, within } from 'storybook/test'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { usePreferences } from '~/composables/usePreferences'
import WhatSelect from './WhatSelect.vue'

// The Activity page's What menu, open.
const meta = preview.meta({
  component: WhatSelect,
  decorators: [inFrame('w-[320px] h-[360px] p-4')],
  parameters: { layout: 'fullscreen' },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByLabelText('What'))
  },
})

export const Everything = meta.story({})

export const CommentsAndReviews = meta.story({
  decorators: [withWorkspace({ setup: () => void usePreferences().setActivityCategories(['comments', 'reviews']) })],
})
