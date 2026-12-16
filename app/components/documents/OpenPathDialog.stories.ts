import { userEvent, within } from 'storybook/test'
import preview from '../../../.storybook/preview'
import OpenPathDialog from './OpenPathDialog.vue'

const meta = preview.meta({
  component: OpenPathDialog,
  args: { open: true },
  parameters: { layout: 'fullscreen' },
})

export const Empty = meta.story({})

/** A path with a typo: the story's disk has no such file, so the dialog says so and stays open. */
export const FileMissing = meta.story({
  play: async () => {
    // The dialog shows outside the story's canvas.
    const field = await within(document.body).findByLabelText('Path')
    await userEvent.type(field, '~/dev/project/docs/plna.md{Enter}')
  },
})
