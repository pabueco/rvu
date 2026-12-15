import { userEvent, within } from 'storybook/test'
import preview from '../../../.storybook/preview'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { usePreferences } from '~/composables/usePreferences'
import ReadingPopover from './ReadingPopover.vue'

// The Aa button at the end of the reader's bar, opened.
const meta = preview.meta({
  component: ReadingPopover,
  decorators: [inFrame('w-[460px] h-[420px] items-end p-2')],
  parameters: { layout: 'fullscreen' },
  play: async ({ canvasElement }) => {
    await userEvent.click(within(canvasElement).getByLabelText('Reading settings'))
  },
})

/** Nothing set for documents yet: they read in sans, at the threads' size and width. */
export const Inherited = meta.story({})

/** Larger serif text in a narrower column: the size and width offer to go back to the threads'. */
export const Overridden = meta.story({
  decorators: [
    withWorkspace({
      setup: () =>
        void usePreferences().setDocumentReading({ textSize: 18, maxWidth: 760, lineSpacing: 1.9, bodyFont: 'serif' }),
    }),
  ],
})

/** A font named in Settings is none of the three, so none is picked. */
export const NamedFont = meta.story({
  decorators: [
    withWorkspace({ setup: () => void usePreferences().setDocumentReading({ bodyFont: { name: 'Georgia' } }) }),
  ],
})
