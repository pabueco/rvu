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

/** Still comparing, so there's no group to open yet. */
export const Comparing = meta.story({ args: { label: 'Comparing…', folded: true, loading: true } })
