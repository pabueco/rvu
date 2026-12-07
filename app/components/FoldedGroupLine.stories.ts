import preview from '../../.storybook/preview'
import { inFrame } from '../../.storybook/frame'
import FoldedGroupLine from './FoldedGroupLine.vue'

const meta = preview.meta({
  component: FoldedGroupLine,
  decorators: [inFrame('w-[380px] p-1.5')],
  parameters: { layout: 'fullscreen' },
})

/** The Files tab's unchanged files, folded away under the list. */
export const Folded = meta.story({ args: { label: '4 files unchanged since your review', folded: true, indent: 8 } })

/** The same group unfolded, its files listed below. */
export const Open = meta.story({ args: { label: '4 files unchanged since your review', folded: false, indent: 8 } })

/** The Conversation tab's quiet threads, whose words run past the list's width, so they wrap. */
export const LongLine = meta.story({
  args: { label: '2 threads quiet since your review · 1 waiting on jonas, anna', folded: true },
})

/** Still comparing, so there's no group to open yet. */
export const Comparing = meta.story({ args: { label: 'Comparing…', folded: true, inert: true } })

/** The Conversation tab's compare failed with no thread quiet, so the line only says why nothing is folded. */
export const CouldntTell = meta.story({
  args: { label: 'Couldn’t tell whose code changed', folded: true, inert: true },
})
