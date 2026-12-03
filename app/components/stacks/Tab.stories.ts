import preview from '../../../.storybook/preview'
import { API, WEB, prs, snapshots } from '../../../.storybook/fixtures'
import { inFrame } from '../../../.storybook/frame'
import { withWorkspace } from '../../../.storybook/workspace'
import { usePrSelection } from '~/composables/usePrSelection'
import Tab from './Tab.vue'

// PR view's Stack tab, which draws the stack's strip and its PR list.
const meta = preview.meta({
  component: Tab,
  decorators: [inFrame('w-[1100px] h-[600px]'), withWorkspace({ repos: [WEB, API], snapshots, prTab: 'stack' })],
  parameters: { layout: 'fullscreen' },
})

export const BottomOfStack = meta.story({
  decorators: [withWorkspace({ selection: { kind: 'pr', prKey: prs.sessionStore.key } })],
})

export const MiddleOfStack = meta.story({
  decorators: [withWorkspace({ selection: { kind: 'pr', prKey: prs.refreshTokens.key } })],
})

/** All three picked: each has its own reviewer and only some have each label, so both show faded. */
export const PickingPrs = meta.story({
  decorators: [
    withWorkspace({
      selection: { kind: 'pr', prKey: prs.sessionStore.key },
      setup: () => {
        const { setSelecting, selectOnly } = usePrSelection()
        setSelecting(true)
        selectOnly([prs.sessionStore.key, prs.refreshTokens.key, prs.sessionBanner.key])
      },
    }),
  ],
})
