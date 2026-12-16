import preview from '../../.storybook/preview'
import { prs } from '../../.storybook/fixtures'
import { inFrame } from '../../.storybook/frame'
import PageBar from './PageBar.vue'

// The bar on top of PR, stack, document and followed Activity pages.
const meta = preview.meta({
  component: PageBar,
  decorators: [inFrame('w-[640px]')],
  parameters: { layout: 'fullscreen' },
})

/** A PR whose title doesn't fit: only its crumb gives way. */
export const LongTitle = meta.story({
  args: {
    items: [
      { label: prs.longTitle.repo },
      { label: 'Session refresh', icon: 'i-lucide-layers' },
      { label: `#${prs.longTitle.number} ${prs.longTitle.title}` },
    ],
    menu: [
      [
        { label: 'Copy link to PR', icon: 'i-lucide-link', shortcut: 'copyPrLink' },
        { label: 'Copy title', icon: 'i-lucide-text-cursor', shortcut: 'copyTitle' },
      ],
      [{ label: 'Refresh', icon: 'i-lucide-refresh-cw', shortcut: 'refreshPr' }],
    ],
  },
})

/** Following a stack on the Activity page: a way back, the stack with its glyph, and no ⋯ menu. */
export const FollowingInActivity = meta.story({
  args: {
    items: [
      { label: 'Activity', onClick: () => {} },
      { label: 'Session refresh', glyph: { kind: 'stack', tone: null } },
    ],
  },
})
